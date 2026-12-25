"""The module: classes, aliases, readers of tagged unions, and one function per operation."""

from __future__ import annotations

import re
import textwrap
from dataclasses import dataclass, field

from hidden import hidden
from names import BUILTINS, camel, safe, snake
from schemas import RESERVED, Class, Schemas, Type, Union, of, split_union
from spec import Body, Operation, Parameter, PathItem, Schema, Spec, ref_name

_IMPORTS = {
    "collections.abc": ("Callable", "Sequence"),
    "dataclasses": ("dataclass", "field"),
    "typing": ("ClassVar", "Final", "Generic", "Literal", "Never", "TypeAlias", "TypeVar"),
    "urllib.parse": ("quote", "urlencode"),
}
_MSGSPEC = ("UNSET", "Raw", "Struct", "UnsetType")

_REQUEST = '''
A = TypeVar("A")
F = TypeVar("F")


@dataclass(frozen=True, slots=True, kw_only=True)
class Request:
    """One HTTP request of an operation."""

    method: str
    #: Filled in and percent-encoded.
    path: str
    query: tuple[tuple[str, str], ...] = ()
    headers: tuple[tuple[str, str], ...] = ()
    #: The JSON body. Not in the repr: it may hold a secret.
    body: bytes | None = field(default=None, repr=False)
    #: The media type of a body that is not JSON: the caller sends the content itself.
    upload: str | None = None

    @property
    def target(self) -> str:
        """``path`` with its query. A space is ``%20``, never ``+``."""
        if not self.query:
            return self.path
        return f"{self.path}?{urlencode(self.query, quote_via=quote)}"


@dataclass(frozen=True, slots=True, kw_only=True)
class Operation(Request, Generic[A, F]):
    """A request and how its answer is read."""

    #: Reads a whole answer.
    answer: Callable[[bytes], A]
    #: Reads one line of an answer that is streamed as NDJSON.
    frame: Callable[[bytes], F]
'''

_HIDING = '''
class _Hiding(Struct, frozen=True):
    """A struct whose secrets do not show when it is printed. They read as they are."""

    _hidden: ClassVar[tuple[str, ...]] = ()

    def __rich_repr__(self) -> list[tuple[str, object]]:
        shown: list[tuple[str, object]] = []
        for name in self.__struct_fields__:
            value: object = getattr(self, name)
            shown.append((name, "[redacted]" if value and name in self._hidden else value))
        return shown

    def __repr__(self) -> str:
        shown = ", ".join(f"{name}={value!r}" for name, value in self.__rich_repr__())
        return f"{type(self).__name__}({shown})"
'''

#: What can hold no text.
_PLAIN = frozenset({"bool", "int", "float", "null"})

_PAIRS = """
_Value: TypeAlias = "str | int | float | bool | Sequence[str] | Sequence[int] | None"


def _pairs(*items: tuple[str, _Value]) -> tuple[tuple[str, str], ...]:
    out: list[tuple[str, str]] = []
    for name, value in items:
        if value is None:
            continue
        if isinstance(value, bool):
            out.append((name, "true" if value else "false"))
        elif isinstance(value, (str, int, float)):
            out.append((name, str(value)))
        else:
            out.extend((name, str(v)) for v in value)
    return tuple(out)
"""

_HELPERS = {
    "_segment": """
def _segment(name: str, value: str | int) -> str:
    text = str(value)
    # URL parsing would resolve these to another operation.
    if text in ("", ".", ".."):
        msg = f"{name} is missing or not an ID: {text!r}."
        raise BadInputError(msg)
    try:
        return quote(text, safe="")
    except UnicodeError:
        msg = f"{name} has an unpaired surrogate, so it is not an ID."
        raise BadInputError(msg) from None
""",
    "_raw": """
def _raw(data: bytes) -> bytes:
    return data
""",
    "_nothing": """
def _nothing(_: bytes) -> None:
    return None
""",
    "_no_frames": """
def _no_frames(_: bytes) -> Never:
    msg = "this operation does not stream"
    raise TypeError(msg)
""",
    "_or_empty": """
def _or_empty(read: Callable[[bytes], A]) -> Callable[[bytes], A | None]:
    return lambda data: read(data) if data else None
""",
}


def _api_signature(arguments: list[str], keywords: list[str]) -> str:
    """The parameters of the ``beyond.api`` method.

    Two strings side by side in positions swap without a checker seeing it, so from the second of
    them on each is keyword only.
    """
    strings = [argument.endswith(": str") for argument in arguments]
    at = next((i for i in range(1, len(arguments)) if strings[i - 1] and strings[i]), None)
    if at is None:
        at = len(arguments)
    named = [*arguments[at:], *keywords]
    return ", ".join([*arguments[:at], *(["*", *named] if named else [])])


#: The longest line of the generated files.
_WIDTH = 100


def _wrap(line: str, indent: int, hanging: int = 0) -> list[str]:
    """``line`` in lines that fit at ``indent``, what follows the first ``hanging`` further in."""
    own = len(line) - len(line.lstrip())
    return textwrap.wrap(
        line.strip(),
        width=_WIDTH - indent,
        initial_indent=" " * own,
        subsequent_indent=" " * (own + hanging),
        break_long_words=False,
        break_on_hyphens=False,
    ) or [""]


def ended(text: str) -> str:
    """``text`` with the full stop the document may have left out."""
    text = text.strip()
    return text if not text or text.endswith((".", "!", "?", ":")) else f"{text}."


def docstring(text: str, indent: str) -> str:
    text = text.strip().replace("\\", "\\\\").replace('"""', "'''")
    if not text:
        return ""
    # Three of them end the first line.
    room = len(indent) + 3
    lines: list[str] = []
    for index, line in enumerate(text.split("\n")):
        entry = line.startswith("    ") and ":" in line
        lines += _wrap(line, len(indent) if index else room, 4 if entry else 0)
    if lines[-1].endswith('"'):
        lines[-1] += " "
    one = f'{indent}"""{lines[0]}"""'
    if len(lines) == 1 and len(one) <= _WIDTH:
        return f"{one}\n"
    body = "".join(f"{indent}{line}".rstrip() + "\n" for line in lines[1:])
    return f'{indent}"""{lines[0]}\n{body}{indent}"""\n'


@dataclass
class Method:
    """An operation as a method of ``beyond.api``."""

    group: str
    name: str
    function: str
    #: Parameters as they are written in the signature, and the arguments that pass them on.
    signature: str
    call: str
    answer: str
    #: The document's summary and description.
    summary: str
    description: str
    #: Each parameter, and what is said of it.
    args: list[tuple[str, str]] = field(default_factory=list[tuple[str, str]])


def method_doc(m: Method) -> str:
    """The docstring of a method of ``beyond.api``."""
    title = m.summary or f"Call ``{m.function}``"
    parts = [ended(title)]
    if m.description:
        parts.append(m.description.strip())
    if m.args:
        parts.append("Args:\n" + "\n".join(f"    {n}: {t}" for n, t in m.args))
    if m.answer != "None":
        parts.append(f"Returns:\n    The answer's body, ``{m.answer.replace(' | None', '')}``.")
    return "\n\n".join(parts)


def _type_words(expr: str) -> str:
    """What a type says to someone the document says nothing to."""
    if found := re.fullmatch(r"Literal\[(.*)\]( \| None)?", expr):
        return f"One of ``{found[1]}``."
    return f"A ``{expr.removesuffix(' | None')}``."


@dataclass
class _Answer:
    annotation: str
    decode: str


class Renderer:
    def __init__(self, spec: Spec) -> None:
        self.spec = spec
        self.schemas = Schemas(spec)
        self.decoders: dict[str, str] = {}
        self.functions: list[str] = []
        self.unused: list[str] = []
        self.methods: list[Method] = []
        #: What the document has no words for: a parameter of an operation, or a class or a field.
        self.wordless: list[tuple[str, str]] = []
        self.unsaid: list[str] = []

    # ---- references ----------------------------------------------------------------------------

    def parameter(self, p: Parameter) -> Parameter:
        return p if p.ref is None else self.spec.components.parameters[ref_name(p.ref)]

    def request_body(self, b: Body) -> Body:
        return b if b.ref is None else self.spec.components.request_bodies[ref_name(b.ref)]

    def response(self, b: Body) -> Body:
        return b if b.ref is None else self.spec.components.responses[ref_name(b.ref)]

    def parameters(self, item: PathItem, op: Operation) -> list[Parameter]:
        found = {
            (p.place, p.name): p for p in map(self.parameter, (*item.parameters, *op.parameters))
        }
        return list(found.values())

    def operations(self) -> list[tuple[str, str, PathItem, Operation]]:
        return [
            (m, path, item, op)
            for path, item in self.spec.paths.items()
            for m, op in item.operations()
        ]

    def reach(self) -> None:
        for _, _, item, op in self.operations():
            for p in self.parameters(item, op):
                self.schemas.reach(p.schema or Schema(type="string"), sent=True)
            if op.request_body is not None:
                for media in self.request_body(op.request_body).content.values():
                    if media.schema is not None:
                        self.schemas.reach(media.schema, sent=True)
            for status, answer in op.responses.items():
                for media in self.response(answer).content.values():
                    if media.schema is not None and status.startswith("2"):
                        self.schemas.reach(media.schema, sent=False)
        # Schemas no operation uses (an error's, say) are generated too, as received.
        for name in self.schemas.schemas:
            if not {(name, True), (name, False)} & self.schemas.reached:
                self.unused.append(name)
        for name in self.unused:
            self.schemas.reach(Schema(ref=f"#/components/schemas/{name}"), sent=False)

    # ---- decoders ------------------------------------------------------------------------------

    def decode(self, t: Type) -> _Answer:
        """How a received ``t`` is read from its own bytes."""
        if t.reader is not None:
            return _Answer(f"{t.expr} | UnknownVariant", t.reader)
        if t.expr == "Raw":
            return _Answer("bytes", "_raw")
        name = "_" + snake(t.expr).upper()
        number = 2
        while self.decoders.get(name, t.expr) != t.expr:
            name = f"_{snake(t.expr).upper()}_{number}"
            number += 1
        self.decoders[name] = t.expr
        return _Answer(t.expr, f"{name}.decode")

    def answers(self, op: Operation, hint: str) -> tuple[_Answer, _Answer]:
        """The whole answer and one line of a streamed one, from every success the spec lists."""
        whole: dict[str, Type] = {}
        line: dict[str, Type] = {}
        other = empty = False
        for status, raw in op.responses.items():
            if not status.startswith("2"):
                continue
            content = self.response(raw).content
            empty = empty or not content
            for media_type, media in content.items():
                if "ndjson" in media_type:
                    t = self.schemas.type_of(media.schema or Schema(), f"{hint}Frame", sent=False)
                    line[t.expr] = t
                elif media_type.endswith("json"):
                    t = self.schemas.type_of(
                        media.schema or Schema(), f"{hint}Response", sent=False
                    )
                    whole[t.expr] = t
                else:
                    other = True
        frame = self.one(line, hint) if line else _Answer("Never", "_no_frames")
        if whole:
            answer = self.one(whole, hint)
            if empty:
                answer = _Answer(f"{answer.annotation} | None", f"_or_empty({answer.decode})")
        elif other:
            answer = _Answer("bytes", "_raw")
        else:
            answer = _Answer("None", "_nothing")
        return answer, frame

    def one(self, types: dict[str, Type], hint: str) -> _Answer:
        if len(types) == 1:
            return self.decode(next(iter(types.values())))
        forms = [f for t in types.values() for f in t.forms]
        if forms.count("object") > 1:
            self.schemas.untagged.append(f"{hint} ({' | '.join(types)})")
            return _Answer("bytes", "_raw")
        return self.decode(of(" | ".join(types), *forms))

    # ---- operations ----------------------------------------------------------------------------

    def operation(self, method: str, path: str, item: PathItem, op: Operation) -> None:
        wanted = op.operation_id or f"{method} {path}"
        name = safe(
            snake(wanted), BUILTINS | RESERVED | {f.split("(")[0][4:] for f in self.functions}
        )
        hint = camel(wanted)
        parameters = self.parameters(item, op)
        in_path = sorted(
            (p for p in parameters if p.place == "path"), key=lambda p: path.find(f"{{{p.name}}}")
        )
        rest = [p for p in parameters if p.place != "path"]
        taken = BUILTINS | {"body"}
        arguments: list[str] = []
        keywords: list[str] = []
        said: list[tuple[str, str]] = []
        pairs: dict[str, list[str]] = {"query": [], "header": []}
        url = path
        sends: list[str] = []
        for p in (*in_path, *rest):
            attr = safe(snake(p.name), taken)
            taken = taken | {attr}
            t = self.schemas.type_of(
                p.schema or Schema(type="string"), f"{hint}{camel(p.name)}", sent=True
            )
            words = ended(" ".join(p.description.split()))
            if not words:
                words = _type_words(t.expr)
                self.wordless.append((wanted, attr))
            if p.place != "path" and not p.required:
                words += " Left out, it is not sent."
            said.append((attr, words))
            if p.place == "path":
                arguments.append(f"{attr}: {t.expr}")
                url = url.replace(f"{{{p.name}}}", f"{{_segment('{attr}', {attr})}}")
                continue
            if p.place not in pairs:
                msg = f"{name}: a parameter in {p.place} is not supported"
                raise ValueError(msg)
            expr, default = t.expr, ""
            if "array" in t.forms:
                # Not ``Sequence``: a ``str`` is one, of its letters.
                expr = f"{expr} | tuple[{expr.removeprefix('list[').removesuffix(']')}, ...]"
                default = "" if p.required else " = ()"
            elif not p.required:
                expr, default = expr if "null" in t.forms else f"{expr} | None", " = None"
            keywords.append(f"{attr}: {expr}{default}")
            pairs[p.place].append(f'("{p.name}", {attr})')
        if op.request_body is not None:
            body = self.request_body(op.request_body)
            media_type, media = next(iter(body.content.items()))
            words = ended(" ".join(body.description.split()))
            if media_type.endswith("json"):
                t = self.schemas.type_of(media.schema or Schema(), f"{hint}Body", sent=True)
                if not words:
                    words = f"The body of the request, a ``{t.expr}``."
                    self.wordless.append((wanted, "body"))
                if not body.required:
                    words += " Left out, none is sent."
                said.insert(len(in_path), ("body", words))
                if body.required:
                    arguments.append(f"body: {t.expr}")
                    sends.append("body=msgspec.json.encode(body)")
                else:
                    arguments.append(f"body: {t.expr} | None = None")
                    sends.append("body=None if body is None else msgspec.json.encode(body)")
            else:  # not JSON: the caller gives the content itself
                said.insert(len(in_path), ("body", words or "The content, sent as it is."))
                arguments.append("body: bytes")
                sends += ["body=body", f'upload="{media_type}"']
        answer, frame = self.answers(op, hint)
        if method == "delete" and answer.annotation != "None" and "| None" not in answer.annotation:
            # A repeat after a lost answer finds it gone, with no body to read.
            answer = _Answer(f"{answer.annotation} | None", f"_or_empty({answer.decode})")
        named = (("query", pairs["query"]), ("headers", pairs["header"]))
        sends[:0] = [f"{key}=_pairs({', '.join(values)})" for key, values in named if values]
        where = f'f"{url}"' if "{" in url else f'"{url}"'
        fields = [f'method="{method.upper()}"', f"path={where}", *sends]
        fields += [f"answer={answer.decode}", f"frame={frame.decode}"]
        signature = ", ".join(arguments + (["*", *keywords] if keywords else []))
        summary = f"{ended(op.summary)}\n\n{op.description}" if op.summary else op.description
        doc = docstring(summary, "    ")
        group, _, short = wanted.partition("#")
        names = [a.split(":", 1)[0] for a in arguments]
        names += [f"{k}={k}" for k in (k.split(":", 1)[0] for k in keywords)]
        self.methods.append(
            Method(
                group=snake(group),
                name=safe(snake(short or group)),
                function=name,
                signature=_api_signature(arguments, keywords),
                call=", ".join(names),
                answer=answer.annotation,
                summary=op.summary,
                description=op.description,
                args=said,
            )
        )
        self.functions.append(
            f"def {name}({signature}) -> Operation[{answer.annotation}, {frame.annotation}]:\n"
            f"{doc}    return Operation({', '.join(fields)},)\n"
        )

    # ---- classes -------------------------------------------------------------------------------

    def record(self, c: Class) -> str:
        options = "frozen=True, kw_only=True"
        if c.sent:
            options += ", omit_defaults=True"
        if c.tag is not None:
            options += f', tag_field="{c.tag[0]}", tag="{c.tag[1]}"'
        fields = [f for f in c.fields if c.tag is None or f.key != c.tag[0]]
        used = {word for f in fields for word in re.findall(r"\w+", f.type.expr)}
        taken: set[str] = set(used)
        lines: list[str] = []
        secret: list[str] = []
        for f in fields:
            attr = safe(snake(f.key), taken)
            taken.add(attr)
            if not f.type.forms <= _PLAIN and hidden(c.name, f.key, snake(f.key), f.doc):
                secret.append(attr)
            expr, default = f.type.expr, ""
            if not f.required:
                if c.sent and f.nullable:
                    members = [m for m in split_union(expr) if m != "None"]
                    expr, default = " | ".join([*members, "UnsetType", "None"]), "UNSET"
                else:
                    expr = expr if f.nullable or "any" in f.type.forms else f"{expr} | None"
                    default = "None"
            if attr != f.key:
                given = f"default={default}, " if default else ""
                default = f'_field({given}name="{f.key}")'
            if not f.doc:
                self.unsaid.append(f"{c.name}.{attr}")
            lines.append(
                f"    {attr}: {expr}"
                + (f" = {default}" if default else "")
                + "\n"
                + docstring(ended(f.doc), "    ")
            )
        doc = c.doc
        if not doc:
            self.unsaid.append(c.name)
            doc = f"``{c.name}``, as {'you send it' if c.sent else 'the API sends it'}."
        body = docstring(ended(doc), "    ") + "".join(lines)
        base = "Struct"
        if secret:
            base = "_Hiding"
            names = "".join(f'"{attr}", ' for attr in secret)
            body += f"    _hidden: ClassVar[tuple[str, ...]] = ({names})\n"
        return f"class {c.name}({base}, {options}):\n{body or '    pass' + chr(10)}"

    def aliases(self) -> list[str]:
        """Aliases are values: each comes after the aliases it names."""
        out: dict[str, str] = {}
        visiting: set[str] = set()

        def put(name: str) -> None:
            if name in out:
                return
            visiting.add(name)
            expr = self.schemas.aliases[name]
            for word in re.findall(r"\w+", expr):
                if word in visiting:
                    expr = "object"  # a type that contains itself
                elif word in self.schemas.aliases:
                    put(word)
            visiting.discard(name)
            out[name] = f'{name}: TypeAlias = {expr}\n"""One of the shapes of ``{name}``."""\n'

        for name in self.schemas.aliases:
            put(name)
        return list(out.values())

    def readers(self) -> list[str]:
        unions: list[Union] = list(self.schemas.unions.values())
        if not unions:
            return []
        out = [
            "class UnknownVariant(_Hiding, frozen=True):\n"
            '    """A member of a tagged union that this version does not know."""\n\n'
            "    tag: str\n"
            '    """What says which member it is."""\n'
            "    raw: bytes\n"
            '    """The member as it was sent."""\n'
            '    _hidden: ClassVar[tuple[str, ...]] = ("raw",)\n'
        ]
        out += [
            f'class _TagIn{camel(key)}(Struct):\n    tag: str = _field(name="{key}")\n'
            for key in dict.fromkeys(u.tag_field for u in unions)
        ]
        for u in unions:
            decoder = self.decode(of(u.alias, "object")).decode
            tags = ", ".join(f'"{t}"' for t in u.tags)
            out.append(
                f"def {u.reader}(data: bytes | Raw) -> {u.alias} | UnknownVariant:\n"
                f'    """Reads a ``{u.alias}``.\n\n'
                f"    One whose ``{u.tag_field}`` is not known is an ``UnknownVariant``.\n"
                '    """\n'
                "    try:\n"
                f"        return {decoder}(data)\n"
                "    except msgspec.ValidationError:\n"
                f"        tag = msgspec.json.decode(data, type=_TagIn{camel(u.tag_field)}).tag\n"
                f"        if tag in ({tags},):\n"
                "            raise\n"
                "        return UnknownVariant(tag, bytes(data))\n"
            )
        return out

    def render(self, source: str, *, functions: bool = True) -> str:
        self.reach()
        for method, path, item, op in self.operations():
            self.operation(method, path, item, op)
        for name in self.unused:
            self.schemas.named(name, sent=False)
        readers = self.readers()
        for c in self.schemas.classes.values():
            if c.tag is not None:  # a tag is not a member: no alias for its one value
                self.schemas.known.pop(f"Known{c.name}{camel(c.tag[0])}", None)
        classes = [self.record(c) for c in self.schemas.classes.values()]
        known = [
            f'{name}: TypeAlias = {expr}\n"""The values this version knows of ``{name[5:]}``."""\n'
            for name, expr in self.schemas.known.items()
        ]
        decoders = [
            f"{name}: Final = msgspec.json.Decoder({expr})\n"
            for name, expr in self.decoders.items()
        ]
        body = [_REQUEST, *classes, "".join(known), "".join(self.aliases()), "".join(decoders)]
        written = "\n\n".join(self.functions) if functions else ""
        helpers = [text for name, text in _HELPERS.items() if re.search(rf"\b{name}\b", written)]
        if "_pairs(" in written:
            helpers.append(_PAIRS)
        if not functions:
            body = body[1:]  # no operations: no ``Request``
        if any("(_Hiding, " in x for x in (*classes, *readers)):
            body.insert(body.index(classes[0]), _HIDING)
        text = "\n\n".join(x for x in (*body, *helpers, *readers, written) if x)
        code = re.sub(r'""".*?"""|#[^\n]*', "", text, flags=re.DOTALL)
        used = set(re.findall(r"\w+", code))
        head = [
            f'"""Generated by wiregen from {source}. Do not edit."""\n',
            "from __future__ import annotations\n",
        ]
        for module, names in _IMPORTS.items():
            # A member of the API may be called ``field``: ``Request`` alone needs it.
            wanted = [n for n in names if n in used and (n != "field" or functions)]
            if wanted:
                head.append(f"from {module} import {', '.join(wanted)}")
        head.append("")
        if "msgspec" in used:
            head.append("import msgspec")
        if wanted := [n for n in _MSGSPEC if n in used]:
            head.append(f"from msgspec import {', '.join(wanted)}")
        if "_field" in used:
            head.append("from msgspec import field as _field")
        if "BadInputError" in used:
            head.append("\nfrom beyond_sdk.errors import BadInputError")
        return "\n".join(head) + "\n\n" + text.lstrip("\n")


@dataclass
class Generated:
    module: str
    methods: list[Method]
    #: Unions whose members nothing tells apart.
    untagged: list[str]
    #: What the document has no words for.
    wordless: list[tuple[str, str]]
    unsaid: list[str]


def generate(spec: Spec, source: str, *, functions: bool = True) -> Generated:
    renderer = Renderer(spec)
    module = renderer.render(source, functions=functions)
    return Generated(
        module, renderer.methods, renderer.schemas.untagged, renderer.wordless, renderer.unsaid
    )
