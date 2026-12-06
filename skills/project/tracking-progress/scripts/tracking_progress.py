#!/usr/bin/env python3
"""Scan a repo's .scratch directory and render a task-progress report.

Writes .scratch/progress.html — a single self-contained page, no network,
no build step. Open it directly in a browser.

Design: 晨雾企业台 admin console — light blue-white canvas, white cards, one
blue accent reserved for work you can start right now; hash-routed views so
every tab/menu item behaves like its own page. Numbers still state how they
were counted (see the 口径 note on the overview).

Usage: python3 tracking_progress.py [repo-root]
"""

from __future__ import annotations

import base64
import html
import json
import os
import re
import sys
import tempfile
import time
import traceback
from datetime import datetime, timedelta, timezone
from dataclasses import dataclass, field
from pathlib import Path

# 错误日志:一行一条 JSON {"t","pid","event",...},只留最近 3 小时。
# 测试 monkeypatch LOG_PATH 重定向,不写真 /tmp。
LOG_PATH = Path("/tmp/tracking-progress.log" if os.name == "posix"
                else os.path.join(tempfile.gettempdir(), "tracking-progress.log"))
LOG_KEEP = timedelta(hours=3)


def _prune_log(path: Path) -> None:
    # 首行已超 3 小时才整文件重写;并发撞车只会丢旧行
    cutoff = datetime.now(timezone.utc) - LOG_KEEP
    with path.open("r", encoding="utf-8") as fh:
        first = fh.readline()
        if not first or datetime.fromisoformat(json.loads(first)["t"]) >= cutoff:
            return
        lines = [first] + fh.readlines()
    keep = []
    for ln in lines:
        try:
            if datetime.fromisoformat(json.loads(ln)["t"]) >= cutoff:
                keep.append(ln)
        except (ValueError, KeyError, TypeError):
            pass
    tmp = path.with_name(f"{path.name}.{os.getpid()}.tmp")
    tmp.write_text("".join(keep), encoding="utf-8")
    os.replace(tmp, path)


def log_error(where: str, exc: BaseException | None = None, message: str = "") -> None:
    """记一条 event=error;任何失败都吞掉,不许影响主流程。"""
    try:
        rec = {"t": datetime.now(timezone.utc).isoformat(), "pid": os.getpid(),
               "event": "error", "where": where,
               "message": " ".join(filter(None, [f"{type(exc).__name__}: {exc}" if exc else "", message]))}
        if exc is not None and exc.__traceback__ is not None:
            rec["traceback"] = "".join(
                traceback.format_exception(type(exc), exc, exc.__traceback__))
        try:
            _prune_log(LOG_PATH)
        except Exception:
            pass
        with LOG_PATH.open("a", encoding="utf-8") as fh:
            fh.write(json.dumps(rec, ensure_ascii=False) + "\n")
    except Exception:
        pass


# Directories under .scratch that never hold task state. "report" is the
# wrap-up migration target .scratch/report/ (public archive), "reports" the
# per-feature one-off report dir — neither is scanned for tasks. "session"
# holds per-session state files: parsed separately into the 会话 view, never
# merged into feature tasks.
SKIP_DIRS = {"memory", "research", "report", "reports", "session",
             ".ask-me", "node_modules", ".git"}

# Files that are structural, not tasks — never reported as unrecognised.
KNOWN_FILENAMES = {"map.md", "spec.md", "decisions.md", "readme.md"}

# 设计样例目录:不是普通资产,按语义识别成独立的设计样例区
DESIGN_DIRS = {"design-demos", "demos", "设计样例"}

# 设计样例区只渲染卡片的两类文件:html 活预览 + 图片;其余扩展名折叠计数
DESIGN_EXTS = {".html", ".png", ".jpg", ".jpeg", ".webp", ".svg", ".gif"}

DONE_WORDS = (
    "resolved done closed completed complete fixed merged shipped wontfix "
    "won't-fix 已完成 完成 已解决 已合并 定稿 已抵达目的地 已交付 已归档"
).split()

ACTIVE_WORDS = (
    "claimed in-progress inprogress wip doing started 进行中 在跑 施工中 认领"
).split()

STALE_DAYS = 14
TIMELINE_LIMIT = 15

# Field lines appear bare (`Status: open`) or bold (`**Status:** open`).
# The value must stay on the same line — `\s` would cross the newline and
# swallow the next paragraph as a status ("Blocked by:" followed by an empty
# value used to read the quote underneath and mint phantom ticket ids).
_SAME_LINE = r"[^\S\n]*"
STATUS_RE = re.compile(
    rf"^\s*\**{_SAME_LINE}(?:Status|状态)\s*\**{_SAME_LINE}[:：][^\S\n]*([^\n]+?)\s*$",
    re.I | re.M,
)
TYPE_RE = re.compile(
    rf"^\s*\**{_SAME_LINE}(?:Type|类型)\s*\**{_SAME_LINE}[:：][^\S\n]*([^\n]+?)\s*$",
    re.I | re.M,
)
LABEL_RE = re.compile(
    rf"^\s*\**{_SAME_LINE}(?:Labels?|标签)\s*\**{_SAME_LINE}[:：][^\S\n]*([^\n]+?)\s*$",
    re.I | re.M,
)
BLOCKED_RE = re.compile(
    rf"^\s*\**{_SAME_LINE}(?:Blocked by|Blocked-by|阻塞于|依赖于)\s*\**{_SAME_LINE}"
    r"[:：]?[^\S\n]*([^\n]*?)\s*$",
    re.I | re.M,
)
INLINE_BLOCKED_RE = re.compile(r"[（(](?:阻塞于|blocked by)[:：]?\s*([^）)]+)[）)]", re.I)
H1_RE = re.compile(r"^#\s+(.+?)\s*$", re.M)
CHECKBOX_RE = re.compile(r"^\s*[-*]\s*\[([ xX~/\-])\]\s*(.+?)\s*$")
# 行中段勾选标记:session 状态文件的目标段把标记写在行中(`- R1: [ ] …`),
# 行首正则吃不到;只认单字符标记且整行必须是列表项,正文散文里的 `[x]` 不算。
CHECKBOX_INLINE_RE = re.compile(r"\[([ xX~/\-])\]")
# Leading ticket id inside a title: "01 — foo", "**I01** foo", "23: foo".
# Group 2 captures the separator + trailing whitespace: a bare number with no
# separator must be ≤2 digits AND space-separated to mint an id — that keeps
# map rows like "04 后续扩展" working while rejecting dates ("2026 年计划"),
# error codes ("404 页面修复") and "3rd-party API" (no whitespace at all).
LEAD_ID_RE = re.compile(r"^\**\s*([A-Za-z]{0,3}\d{1,4})\**((?:\s*[—\-·:：.、)])?\s*)(.*)$")
# Hyphen between prefix and digits stays part of the token, so "ADR-0046" and
# "ADR0046" normalise to the same "ADR46" instead of the hyphen dropping it.
ID_TOKEN_RE = re.compile(r"[A-Za-z]{0,3}-?\d{1,4}")
# Strip markdown emphasis only — `_` is part of identifiers like open_session.
MD_NOISE_RE = re.compile(r"[*`]")

DONE, ACTIVE, OPEN, BLOCKED = "done", "active", "open", "blocked"

# 「未完成」「无法完成」「取消完成」「not done」「unresolved」——
# 状态词前面带否定时，子串命中不算数。
NEGATION_RE = re.compile(r"未|不|没|无|非|勿|取消|无法|不能|暂停|not$|n't$|un$")

STATUS_LABEL = {DONE: "已完成", ACTIVE: "进行中", OPEN: "可开工", BLOCKED: "被阻塞"}

STATUS_CLASS = {DONE: "done", ACTIVE: "active", OPEN: "open", BLOCKED: "blocked"}

ROOT = "(根目录)"

PROGRESS = {OPEN: 0, BLOCKED: 0, ACTIVE: 1, DONE: 2}


@dataclass
class Task:
    effort: str
    tid: str
    title: str
    status: str
    blocked_by: list[str] = field(default_factory=list)
    kind: str = ""
    labels: str = ""
    source: str = ""
    mtime: float = 0.0
    raw_status: str = ""
    from_file: bool = False
    # Derived in analyse(): dependency graph facts.
    deps: list[str] = field(default_factory=list)
    dangling: list[str] = field(default_factory=list)
    unlocks: int = 0
    depth: int = 0

    @property
    def key(self) -> str:
        """Identity for dedupe. Untitled checklist rows never collide."""
        return normalise_id(self.tid) if self.tid else f"@{self.source}:{self.title}"

    @property
    def label(self) -> str:
        return self.tid or "—"


@dataclass
class Effort:
    name: str
    path: Path
    is_map: bool = False
    has_spec: bool = False
    mtime: float = 0.0
    tasks: list[Task] = field(default_factory=list)
    # Derived: [(blocker_key, blocked_key)] edges among this effort's tickets.
    edges: list[tuple[str, str]] = field(default_factory=list)
    cycle_edges: list[tuple[str, str]] = field(default_factory=list)
    unknown_nodes: list[str] = field(default_factory=list)
    # spec 级 research/ 下的文档,页面只列链接不解析状态
    research: list[Path] = field(default_factory=list)
    # spec 级 reports/ 的一次性报告,同 research:列链接+预览,不解析状态
    reports: list[Path] = field(default_factory=list)
    # 单文件 feature:顶层 .scratch/<名字>.md,没建目录也该作为一个 feature 呈现
    single: Path | None = None
    # 文件浏览器的底数:feature 目录里用户可见的文件总数(隐藏目录与系统垃圾除外)
    n_files: int = 0
    # 设计样例目录(design-demos/ 等任意层级):每个目录一组「设计样例」区块
    design_dirs: list[Path] = field(default_factory=list)


@dataclass
class Session:
    """一个会话状态文件 `.scratch/session/<id>.md`:独立展示,不并入 feature。"""
    path: Path
    title: str = ""
    mtime: float = 0.0
    tasks: list[Task] = field(default_factory=list)


def negated(head: str, i: int) -> bool:
    """「未完成」「not done」:状态词前缀带否定时，子串命中不算数。"""
    before = head[max(0, i - 4) : i].rstrip()
    return bool(NEGATION_RE.search(before))


def classify(text: str) -> str:
    """Map a free-form status string onto done/active/open."""
    head = re.split(r"[·（(，,。]", MD_NOISE_RE.sub("", text or ""), maxsplit=1)[0]
    head = head.strip().lower()
    if not head:
        return OPEN
    for word in DONE_WORDS:
        i = head.find(word)
        if i >= 0 and not negated(head, i):
            return DONE
    for word in ACTIVE_WORDS:
        i = head.find(word)
        if i >= 0 and not negated(head, i):
            return ACTIVE
    return OPEN


def parse_ids(text: str) -> list[str]:
    """Pull ticket ids out of a 'Blocked by' value; '—' and 'none' mean empty."""
    cleaned = MD_NOISE_RE.sub("", text or "")
    # "None (can start immediately)" — parenthetical prose must not yield ids.
    cleaned = re.sub(r"[（(][^）)]*[）)]", "", cleaned).strip()
    if not cleaned or cleaned.lower() in {"—", "-", "–", "无", "none", "n/a", "nil"}:
        return []
    return [normalise_id(t) for t in ID_TOKEN_RE.findall(cleaned)]


def normalise_id(tid: str) -> str:
    """I01, i1 and I1 are the same ticket. T01 and 01 are not.

    The letter prefix is part of the identity: one effort can run two numbering
    schemes side by side (decision tickets `01..13` and impl tickets `T01..T11`),
    and collapsing them would merge unrelated work.
    """
    match = re.match(r"\s*([A-Za-z]*)-?0*(\d+)", tid or "")
    if not match:
        return (tid or "").strip().lower()
    return match.group(1).upper() + match.group(2)


def split_title(title: str) -> tuple[str, str]:
    """Return (id, remaining title) for '01 — foo'; id is '' when absent."""
    text = MD_NOISE_RE.sub("", title).strip()
    match = LEAD_ID_RE.match(text)
    if match and match.group(3):
        tid, gap = match.group(1), match.group(2)
        if tid.isdigit() and (not gap or len(tid) > 2):
            # 裸数字无分隔符:只在 ≤2 位且后随空白时算票号("04 后续扩展");
            # 日期("2026 年计划")、错误码("404 页面修复")、"3rd-party"不算
            return "", text
        return tid, match.group(3).strip()
    return "", text


def status_from_path(path: Path) -> str | None:
    parts = path.parts
    # 只看 .scratch 以下的段:克隆位置里带 open/done 字样的目录不能翻转判定
    if ".scratch" in parts:
        parts = parts[parts.index(".scratch") + 1 :]
    parts = {p.lower() for p in parts}
    if parts & {"done", "closed", "resolved", "completed", "已完成"}:
        return DONE
    if parts & {"open", "todo", "backlog", "待办"}:
        return OPEN
    return None


def parse_issue_file(path: Path, effort: str) -> Task | None:
    """Parse one ticket file. Returns None when no status can be determined."""
    text = path.read_text(encoding="utf-8", errors="replace")
    heading = H1_RE.search(text)
    title = heading.group(1) if heading else path.stem
    tid, rest = split_title(title)
    if not tid:
        tid, _ = split_title(path.stem)
    title = rest or path.stem

    raw = ""
    blocked = BLOCKED_RE.search(text)
    kind = TYPE_RE.search(text)
    label = LABEL_RE.search(text)
    status_match = STATUS_RE.search(text)
    if status_match:
        raw = status_match.group(1)
        status = classify(raw)
    else:
        # No Status line: fall back to the directory, then to the mere presence
        # of ticket fields — a `Blocked by:` header means this is a ticket, and
        # a ticket nobody marked done is not done.
        status = status_from_path(path)
        if status is None:
            if not (blocked or kind):
                return None
            status = OPEN
    return Task(
        effort=effort,
        tid=tid or path.stem,
        title=title,
        status=status,
        blocked_by=parse_ids(blocked.group(1)) if blocked else [],
        kind=MD_NOISE_RE.sub("", kind.group(1)).strip() if kind else "",
        labels=MD_NOISE_RE.sub("", label.group(1)).strip() if label else "",
        source=str(path),
        mtime=path.stat().st_mtime,
        raw_status=raw,
        from_file=True,
    )


def parse_checklist_file(path: Path, effort: str) -> list[Task]:
    """Pull `- [x] ...` checkpoint lines out of session/*.md / INDEX files."""
    tasks = []
    mtime = path.stat().st_mtime
    for line in path.read_text(encoding="utf-8", errors="replace").splitlines():
        match = CHECKBOX_RE.match(line)
        if not match:
            # 行中段标记(`- R1: [ ] …`):必须是列表项且剥掉标记后还有正文,
            # 否则当普通散文跳过。
            m2 = CHECKBOX_INLINE_RE.search(line)
            body = (line[: m2.start()] + line[m2.end() :]).strip() if m2 else ""
            if not m2 or not re.match(r"[-*]\s+\S", body):
                continue
            mark = m2.group(1)
            body = re.sub(r"^[-*]\s+", "", body)
        else:
            mark, body = match.group(1), match.group(2)
        if mark in "xX":
            status = DONE
        elif mark in "~/-":
            status = ACTIVE
        else:
            status = ACTIVE if any(w in body for w in ACTIVE_WORDS) else OPEN
        inline = INLINE_BLOCKED_RE.search(body)
        tid, rest = split_title(body)
        tasks.append(
            Task(
                effort=effort,
                tid=tid,
                title=(rest or body).strip(),
                status=status,
                blocked_by=parse_ids(inline.group(1)) if inline else [],
                source=str(path),
                mtime=mtime,
            )
        )
    return tasks


def iter_md(root: Path):
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS]
        for name in filenames:
            if name.endswith(".md"):
                p = Path(dirpath) / name
                # 旧路径任务状态文件(scratch 根、feature 根下的 memory.md)已迁到 session/,不再计入
                if name == "memory.md" and len(p.relative_to(root).parts) <= 2:
                    continue
                yield p


# 系统垃圾文件:文件浏览器不收(大小写不敏感)
JUNK_FILES = {".ds_store", "thumbs.db"}


def iter_visible(root: Path):
    """feature 目录里用户可见的每个文件:隐藏目录与系统垃圾文件之外,一个不漏。"""
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if not d.startswith(".")]
        for name in sorted(filenames):
            if name.lower() not in JUNK_FILES:
                yield Path(dirpath) / name


def iter_search(root: Path):
    """全文搜索遍历:进入目录前剪枝 PV_SEARCH_SKIP_DIRS,不走进依赖垃圾目录
    再逐文件判。"""
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d not in PV_SEARCH_SKIP_DIRS]
        for name in sorted(filenames):
            if name.lower() not in JUNK_FILES:
                yield Path(dirpath) / name


def file_stat(path: Path):
    try:
        return path.stat()
    except OSError as e:
        log_error("scan.stat", e, str(path))
        return None


def scan(scratch: Path) -> tuple[list[Effort], list[Path], list[Session]]:
    efforts: dict[str, Effort] = {}
    unparsed: list[Path] = []
    sessions: list[Session] = []

    def effort_for(path: Path) -> Effort:
        rel = path.relative_to(scratch)
        top = len(rel.parts) > 1 and path.parent != scratch / "session"
        name = rel.parts[0] if top else ROOT
        base = scratch / rel.parts[0] if top else scratch
        if name not in efforts:
            efforts[name] = Effort(name=name, path=base, mtime=base.stat().st_mtime)
        return efforts[name]

    def effort_for_single(path: Path, pool: dict, root: Path) -> Effort:
        key = "_" + path.stem  # 前缀避免和同名目录 feature 撞 key
        if key not in pool:
            pool[key] = Effort(name=path.stem, path=root, single=path, mtime=path.stat().st_mtime)
        return pool[key]

    for path in sorted(iter_md(scratch)):
        try:
            name = path.name.lower()
            effort = effort_for(path)
            if name == "map.md":
                effort.is_map = True
                # 地图行也要进任务集:还没建票面文件的条目靠它暴露为「未建票」
                effort.tasks.extend(parse_checklist_file(path, effort.name))
                continue
            if name == "spec.md":
                effort.has_spec = True
                continue
            # Ticket files live anywhere: issues/, impl/, or the effort root.
            if name not in KNOWN_FILENAMES and path.parent != scratch / "session":
                task = parse_issue_file(path, effort.name)
                if task:
                    effort.tasks.append(task)
                    continue
            found = parse_checklist_file(path, effort.name)
            if found:
                effort.tasks.extend(found)
            elif name not in KNOWN_FILENAMES and not path.stem.startswith("00"):
                # `00-INDEX.md` / `00-graph.md` are task indexes, not tasks.
                if len(path.relative_to(scratch).parts) == 1:
                    # 顶层单文件:本身就是个 feature(如 平台管理页-重设计.md)
                    sf = effort_for_single(path, efforts, scratch)
                    sf.single = path
        except OSError as e:
            log_error("scan.read", e, str(path))

    # 会话状态文件:.scratch/session/*.md 逐个解析,独立成组,不进任何 feature。
    sdir = scratch / "session"
    if sdir.is_dir():
        for p in sorted(sdir.glob("*.md")):
            try:
                sessions.append(Session(
                    path=p, title=md_title(
                        p.read_text(encoding="utf-8", errors="replace"), p.stem),
                    mtime=p.stat().st_mtime,
                    tasks=parse_checklist_file(p, "(会话)"),
                ))
            except OSError as e:
                log_error("scan.session", e, str(p))
    sessions.sort(key=lambda s: (-s.mtime, s.path.stem))

    for effort in efforts.values():
        # 顶层 .scratch/research/ 是跨项目历史,不进页;只有 spec 级 research/ 展示
        rdir = effort.path / "research"
        if effort.name != ROOT and rdir.is_dir():
            effort.research = sorted(rdir.glob("*.md"))
        # spec 级 reports/:一次性报告,收尾迁 .scratch/report/<feature>/ 保留
        rdr = effort.path / "reports"
        if effort.name != ROOT and rdr.is_dir():
            try:
                effort.reports = sorted(p for p in rdr.iterdir() if p.is_file())
            except OSError as e:
                log_error("scan.reports", e, str(rdr))
        # 资产目录:design-demos 等按语义识别为设计样例区(任意层级);单文件
        # feature(path=scratch 根)不吸收
        # 一次剪枝遍历(os.walk,进目录前剪隐藏目录)拿全:n_files、mtime、
        # 设计样例目录;单文件 feature 与根不扫目录
        walk_files: list[Path] = []
        walk_mtimes: list[float] = []
        ddirs: list[Path] = []
        if effort.name != ROOT and not effort.single:
            for dirpath, dirnames, filenames in os.walk(effort.path):
                dirnames[:] = [d for d in dirnames if not d.startswith(".")]
                if Path(dirpath) != effort.path and Path(dirpath).name in DESIGN_DIRS:
                    ddirs.append(Path(dirpath))
                for name in filenames:
                    if name.lower() in JUNK_FILES:
                        continue
                    p = Path(dirpath) / name
                    walk_files.append(p)
                    st = file_stat(p)
                    if st is not None:
                        walk_mtimes.append(st.st_mtime)
            # 任意层级的 DESIGN_DIRS 都归设计稿(隐藏目录已剪,不会再命中)
            effort.design_dirs = sorted(ddirs)
            # 文件浏览器:目录里每个文件都可见,只有隐藏目录与系统垃圾被排除
            effort.n_files = len(walk_files)
        effort.tasks = dedupe(effort.tasks)
        # analyse first: it splits blocked_by into real deps and dangling
        # refs, so blocking only counts ids that actually exist.
        analyse(effort)
        resolve_blocking(effort)
        if effort.name != ROOT:
            # spec 更新时间 = 整个文件夹(递归)里文件的最后写入时间;
            # 单文件 feature 无 walk,保留 effort_for_single 的文件自身 mtime
            effort.mtime = max(walk_mtimes, default=effort.mtime)
        elif effort.tasks:
            effort.mtime = max(effort.mtime, max(t.mtime for t in effort.tasks))

    # spec 按更新时间倒序,最近动过的排最前
    ordered = sorted(efforts.values(), key=lambda e: (-e.mtime, e.name))
    kept = [e for e in ordered if e.tasks or e.is_map or e.has_spec or e.single
            or e.n_files]
    return kept, unparsed, sessions


def dedupe(tasks: list[Task]) -> list[Task]:
    """One ticket often appears twice: as a file and as a checklist row.

    Keep the file (it carries the link and the blocking edges) but take the
    furthest-along status of the two — a ticket only ever moves forward.
    """
    merged: dict[str, Task] = {}
    for task in tasks:
        seen = merged.get(task.key)
        if seen is None:
            merged[task.key] = task
            continue
        winner = task if (task.from_file and not seen.from_file) else seen
        loser = seen if winner is task else task
        if PROGRESS[loser.status] > PROGRESS[winner.status]:
            winner.status = loser.status
        winner.blocked_by = winner.blocked_by or loser.blocked_by
        merged[task.key] = winner
    return list(merged.values())


def resolve_blocking(effort: Effort) -> None:
    done_ids = {t.key for t in effort.tasks if t.status == DONE}
    for task in effort.tasks:
        if task.status == OPEN and any(d not in done_ids for d in task.deps):
            task.status = BLOCKED


def analyse(effort: Effort) -> None:
    """Turn blocked_by into graph facts: real deps, dangling refs, depths.

    A blocking id nobody owns is *dangling* — usually a document reference
    (`ADR-0046`) that got minted into a ticket id. It does not block anything
    and the report shows it, because a silent wrong edge is worse than a
    visible odd one.
    """
    by_key = {t.key: t for t in effort.tasks if t.tid}
    for task in effort.tasks:
        task.deps = []
        task.dangling = []
        for raw in task.blocked_by:
            target = by_key.get(raw)
            if target is not None and target is not task:
                task.deps.append(target.key)
            elif target is None:
                task.dangling.append(raw)
        task.unlocks = 0

    for task in effort.tasks:
        for dep in task.deps:
            by_key[dep].unlocks += 1

    effort.edges = [(dep, task.key) for task in effort.tasks for dep in task.deps]

    # Depth = longest chain of blockers, cycles cut on revisit.
    depth: dict[str, int] = {}
    state: dict[str, int] = {}

    def visit(key: str) -> int:
        if key in depth:
            return depth[key]
        if state.get(key) == 1:
            return 0  # cycle: cut here, the edge gets flagged below
        state[key] = 1
        deepest = 0
        for dep in by_key[key].deps:
            deepest = max(deepest, visit(dep) + 1)
        state[key] = 2
        depth[key] = deepest
        return deepest

    for key in by_key:
        visit(key)
    for task in effort.tasks:
        task.depth = depth.get(task.key, 0)

    # An edge that does not advance a layer is part of a cycle.
    effort.cycle_edges = [
        (a, b) for a, b in effort.edges if depth.get(a, 0) >= depth.get(b, 0)
    ]
    effort.unknown_nodes = sorted(
        {raw for t in effort.tasks for raw in t.dangling}
    )


# ────────────────────────────── rendering ──────────────────────────────

# Flowchart-only mermaid build (katex/cytoscape stubbed out), inlined into the
# page so it stays self-contained and offline. Rebuild:
#   npm i mermaid@11 esbuild && esbuild entry.mjs --bundle --minify --format=iife \
#     --global-name=mermaid --alias:katex=stub.js --alias:cytoscape=stub.js \
#     [--external every non-flowchart diagram chunk]
LEDGER_JS = r"""<script>(function(){
var PV2={};try{PV2=JSON.parse(document.getElementById('tp-files').textContent)}catch(e){tpErr('json:tp-files',e.message)}
function esc(t){var d=document.createElement('div');d.textContent=t;return d.innerHTML}
function parseLedger(text){
var out=[],lines=text.split(/\r?\n/),buf=[];
function flush(){if(buf.length){out.push({t:'raw',text:buf.join('\n')});buf=[]}}
lines.forEach(function(l){
if(/^##\s+/.test(l)){flush();out.push({t:'sec',title:l.replace(/^##\s+/,'')});return}
var m=l.match(/^-\s*改成[:：]\s*(.*)$/);
if(m){flush();
var rest=m[1],keys=['原本','我说','为什么','否掉了'],marks=[];
keys.forEach(function(k){var p=rest.indexOf(' | '+k+': ');if(p>=0)marks.push([p,k])});
marks.sort(function(a,b){return a[0]-b[0]});
var f={};f['改成']=marks.length?rest.slice(0,marks[0][0]):rest;
marks.forEach(function(mk,i){
var from=mk[0]+(' | '+mk[1]+': ').length;
var to=i+1<marks.length?marks[i+1][0]:rest.length;
f[mk[1]]=rest.slice(from,to)});
out.push({t:'dec',f:f,ov:/推翻/.test(l)});return}
if(l.trim())buf.push(l)});
flush();return out}
function render(items){var h='',any=false;
items.forEach(function(it){
if(it.t==='sec'){h+="<div class='secmark'>"+esc(it.title)+"</div>"}
else if(it.t==='raw'){
if(!any){h+="<div class='mzero'>以下内容不符合决策行格式,按原文保留</div>";any=true}
h+="<div class='raw'><div class='rl'>原文</div><pre>"+esc(it.text)+"</pre></div>"}
else{var f=it.f;
h+="<article class='dc'>";
if(it.ov)h+="<span class='ostamp'>推翻</span>";
if(f['原本']){h+="<div class='diff'><div class='cell was'><b>原本·已否掉</b><s>"+esc(f['原本'])+"</s></div><div class='cell now'><b>改成</b>"+esc(f['改成'])+"</div></div>"}
else h+="<div class='diff solo'><div class='cell now'><b>改成</b>"+esc(f['改成'])+"</div></div>";
if(f['我说'])h+="<div class='quote'>"+esc(f['我说'])+"</div>";
if(f['为什么'])h+="<div class='why'>"+esc(f['为什么'])+(f['否掉了']?"<span class='kl'>"+esc(f['否掉了'])+"</span>":'')+"</div>";
else if(f['否掉了'])h+="<div class='why'><span class='kl'>"+esc(f['否掉了'])+"</span></div>";
h+="</article>"}});
return h||"<div class='raw'><div class='rl'>原文</div><pre>(空)</pre></div>"}
document.querySelectorAll('.mstub').forEach(function(st,i){
setTimeout(function(){st.classList.add('rise')},40+i*60);
var head=st.querySelector('.mhead'),body=st.querySelector('.mbody');
head.addEventListener('click',function(e){
if(e.target.closest('a'))return;
var open=st.classList.toggle('open');
if(open&&!body.dataset.loaded){
var txt=PV2[st.dataset.mem];
body.innerHTML=txt?render(parseLedger(txt)):"<div class='raw'><div class='rl'>原文</div><pre>这天文件未嵌入(超 2MB 预算或读取失败),点右上「原文」看文件</pre></div>";
body.dataset.loaded='1'}
if(!open){body.innerHTML='';body.dataset.loaded=''}})});
})();</script>"""



MERMAID_JS = (Path(__file__).parent / "mermaid.flow.min.js").read_text(encoding="utf-8")

CSS = """
  :root{
    --ink:#1C2B3A; --ink-2:#5B6E82; --ink-3:#93A5B8;
    --rule:#E3EBF4; --rule-2:#EDF2F8;
    --open:#1D4FD7; --open-fill:#2563EB;
    --active:#B45309; --active-fill:#D97706;
    --blocked:#A16207; --blocked-fill:#D97706;
    --done:#14945B; --done-fill:#16A34A;
    --bg:#F3F7FC; --panel:#FFFFFF; --gap:#F3F7FC; --nav-bg:#FFFFFF; --row-hover:#F8FAFD;
    --underline:rgba(37,99,235,.3); --danger:#D6455D;
    --blue:#2563EB; --blue-2:#1D4FD7; --blue-soft:#EAF0FE;
    --amber-soft:#FBF0DE; --green-soft:#E5F5EC; --gray-soft:#EEF2F7;
    --sh-1:0 1px 2px rgba(28,43,58,.05),0 1px 3px rgba(28,43,58,.06);
    --sh-2:0 10px 28px -10px rgba(28,43,58,.16);
    --sans:-apple-system,BlinkMacSystemFont,"PingFang SC","Noto Sans CJK SC","Hiragino Sans GB",sans-serif;
    --mono:"Maple Mono","JetBrains Mono",ui-monospace,"SF Mono",Menlo,Consolas,monospace;
    color-scheme:light;
  }
  :root[data-theme=dark]{
    --ink:#d7dce1; --ink-2:#9aa4ae; --ink-3:#737d87;
    --rule:#2b3138; --rule-2:#232830;
    --open:#6aa5e3; --open-fill:#2f6fb5;
    --active:#d9a35f; --active-fill:#b5813a;
    --blocked:#c98a80; --blocked-fill:#8f5348;
    --done:#7fae8b; --done-fill:#4a6b52; --bg:#141719;
    --panel:#1a1e22; --gap:#141719; --nav-bg:rgba(20,23,25,.96); --row-hover:#1d2227;
    --underline:rgba(106,165,227,.4); --danger:#e0796c;
    --blue:#60A5FA; --blue-2:#93C5FD; --blue-soft:rgba(47,111,181,.18);
    --amber-soft:rgba(181,129,58,.15); --green-soft:rgba(74,107,82,.2); --gray-soft:rgba(154,164,174,.12);
    --sh-1:none; --sh-2:none;
    color-scheme:dark;
  }
  *{box-sizing:border-box}
  html{scroll-behavior:smooth;scroll-padding-top:118px}
  body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.6 var(--sans);-webkit-font-smoothing:antialiased}
  body::before{content:"";position:fixed;inset:0;pointer-events:none;z-index:0;
    background:radial-gradient(1000px 520px at 18% -10%,rgba(37,99,235,.07),transparent 60%),
               radial-gradient(760px 420px at 90% 0%,rgba(96,165,250,.08),transparent 55%)}
  a{color:var(--open);text-decoration:none;border-bottom:1px solid var(--underline)}
  a:hover{border-bottom-color:var(--open)}
  svg{flex-shrink:0}
  .app{position:relative;z-index:1;display:grid;grid-template-columns:236px minmax(0,1fr);min-height:100vh}
  .side{background:var(--nav-bg);border-right:1px solid var(--rule);display:flex;flex-direction:column;
    position:sticky;top:0;height:100vh;overflow-y:auto;padding:14px 12px;z-index:21}
  .side .workspace{display:flex;align-items:center;gap:10px;padding:6px 8px 14px;border-bottom:1px solid var(--rule);margin-bottom:12px}
  .side .mark{width:32px;height:32px;border-radius:9px;background:linear-gradient(135deg,#3B82F6,#1D4FD7);
    color:#fff;display:grid;place-items:center;font:700 13px var(--mono);box-shadow:0 4px 10px rgba(37,99,235,.35);flex-shrink:0}
  .side .ws{font:600 13.5px var(--sans);line-height:1.35;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .side .ws span{display:block;font:400 11px var(--mono);color:var(--ink-3)}
  .navcap{font:600 10.5px/1 var(--sans);letter-spacing:.08em;color:var(--ink-3);padding:14px 10px 6px;
    display:flex;align-items:center;cursor:pointer;user-select:none;border:0;background:none;width:100%;text-align:left}
  .navcap .chev{width:11px;height:11px;margin-left:auto;transition:transform .18s}
  .navcap.closed .chev{transform:rotate(-90deg)}
  .nav .grp{display:flex;flex-direction:column}
  .navcap.closed+.grp{display:none}
  .nav{display:flex;flex-direction:column}
  .nav a{display:flex;align-items:center;gap:10px;padding:7.5px 10px;border-radius:8px;
    color:var(--ink-2);font:500 13.5px var(--sans);transition:background .14s,color .14s}
  .nav a svg{width:17px;height:17px}
  .nav a:hover{background:var(--row-hover);color:var(--ink)}
  .nav a.on{background:var(--blue-soft);color:var(--blue-2);font-weight:600}
  .nav .cnt{margin-left:auto;font:600 11px var(--mono);color:var(--ink-3);background:var(--gray-soft);
    border-radius:99px;padding:1.5px 7px}
  .nav a.on .cnt{background:rgba(37,99,235,.14);color:var(--blue-2)}
  .nav .proj{padding-left:26px;position:relative}
  .nav .proj::before{content:"";position:absolute;left:16px;top:0;bottom:0;width:1.5px;background:var(--rule)}
  .nav .proj a{padding:5.5px 10px;font-size:13px;min-width:0}
  .nav .proj .nm{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .nav .proj .mini{margin-left:auto;width:40px;height:3px;border-radius:2px;background:var(--gray-soft);
    overflow:hidden;flex-shrink:0;border:1px solid var(--rule-2)}
  .nav .proj .mini i{display:block;height:100%;background:var(--open-fill)}
  .nav .soon{display:flex;align-items:center;gap:10px;padding:7.5px 10px;color:var(--ink-3);font:500 13px var(--sans)}
  .nav .soon .soon-tag{margin-left:auto;font:600 10px var(--mono);color:var(--ink-3);
    border:1px dashed var(--rule);border-radius:99px;padding:2px 7px;white-space:nowrap}
  .side .foot{margin-top:auto;border-top:1px solid var(--rule);padding:12px 8px 4px;display:flex;align-items:center;gap:10px}
  .side .foot .ava{width:30px;height:30px;border-radius:50%;background:linear-gradient(135deg,#60A5FA,#2563EB);
    color:#fff;display:grid;place-items:center;font:600 12px var(--sans);flex-shrink:0}
  .side .foot .who{font:600 12.5px var(--sans);min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .side .foot .who span{display:block;font:400 11px var(--mono);color:var(--ink-3)}
  .right{min-width:0;display:flex;flex-direction:column}
  .top{display:flex;align-items:center;gap:14px;padding:10px 24px;border-bottom:1px solid var(--rule);
    background:var(--nav-bg);position:sticky;top:0;z-index:20}
  .crumb{font:500 13px var(--sans);color:var(--ink-3);white-space:nowrap}
  .crumb b{color:var(--ink);font-weight:600}
  .search{margin-left:auto;display:flex;align-items:center;gap:9px;height:34px;min-width:min(340px,38vw);
    background:var(--row-hover);border:1px solid var(--rule);border-radius:8px;padding:0 12px;
    color:var(--ink-3);font:400 13px var(--sans);cursor:text;transition:border-color .18s,box-shadow .18s}
  .search:focus-within{background:var(--panel);border-color:var(--open);box-shadow:0 0 0 3px rgba(37,99,235,.12)}
  .search svg{opacity:.7}
  .search kbd{font:600 10.5px var(--mono);color:var(--ink-3);background:var(--panel);
    border:1px solid var(--rule);border-radius:5px;padding:2px 5px}
  .search input{all:unset;flex:1;min-width:0;font:400 13px var(--sans);color:var(--ink)}
  .search input::placeholder{color:var(--ink-3)}
  .pagebar{background:var(--nav-bg);border-bottom:1px solid var(--rule);padding:18px 24px 0;position:sticky;top:55px;z-index:19}
  .pagebar .row{display:flex;align-items:center;gap:14px;max-width:1240px;margin:0 auto}
  .pagebar h1{font:700 20px/1.3 var(--sans);letter-spacing:-.3px;margin:0;display:flex;align-items:center;gap:10px}
  .pagebar .scope{font:500 11px var(--mono);color:var(--ink-2);background:var(--row-hover);
    border:1px solid var(--rule);border-radius:99px;padding:3px 10px;font-weight:500;white-space:nowrap}
  .pagebar .acts{margin-left:auto;display:flex;gap:8px}
  .btn{display:inline-flex;align-items:center;gap:7px;height:32px;padding:0 13px;border-radius:8px;
    border:1px solid var(--rule);background:var(--panel);color:var(--ink);font:600 12.5px var(--sans);
    cursor:pointer;transition:box-shadow .15s,border-color .15s}
  .btn:hover{box-shadow:var(--sh-1);border-color:var(--ink-3)}
  .btn.primary{background:var(--open);border-color:var(--open);color:#fff}
  .btn.primary:hover{background:var(--blue-2)}
  .pagebar .tabs{display:flex;gap:20px;max-width:1240px;margin:12px auto 0;overflow-x:auto}
  .pagebar .tabs a{display:flex;align-items:center;gap:7px;padding:9px 0 11px;font:500 13px var(--sans);
    color:var(--ink-2);border-bottom:2px solid transparent;margin-bottom:-1px;transition:color .13s;white-space:nowrap}
  .pagebar .tabs a:hover{color:var(--ink)}
  .pagebar .tabs a.on{color:var(--ink);border-color:var(--open);font-weight:600}
  .pagebar .tabs a .n{font:500 10.5px var(--mono);color:var(--ink-3);background:var(--gray-soft);
    border-radius:99px;padding:1px 6px}
  .pagebody{max-width:1240px;width:100%;margin:0 auto;padding:20px 24px 70px;position:relative;z-index:1}
  /* 入场编排 */
  .rise{opacity:0;transform:translateY(10px);animation:tprise .55s cubic-bezier(.22,.9,.3,1) forwards}
  @keyframes tprise{to{opacity:1;transform:none}}
  .d1{animation-delay:.04s}.d2{animation-delay:.1s}.d3{animation-delay:.16s}.d4{animation-delay:.22s}.d5{animation-delay:.28s}
  @media (prefers-reduced-motion:reduce){.rise{animation:none;opacity:1;transform:none}}
  .focus{display:flex;align-items:center;gap:13px;background:linear-gradient(90deg,var(--blue-soft),rgba(234,240,254,.35));
    border:1px solid var(--rule);border-radius:12px;padding:12px 18px;margin-bottom:16px}
  :root[data-theme=dark] .focus{background:var(--blue-soft)}
  .focus .pulse{width:9px;height:9px;border-radius:50%;background:var(--open-fill);flex-shrink:0;
    box-shadow:0 0 0 0 rgba(37,99,235,.4);animation:pulse 2s infinite}
  @keyframes pulse{70%{box-shadow:0 0 0 9px rgba(37,99,235,0)}100%{box-shadow:0 0 0 0 rgba(37,99,235,0)}}
  .focus .ft{font:600 13.5px/1.55 var(--sans)}
  .focus .ft em{font-style:normal;color:var(--blue-2)}
  .focus .btn{flex-shrink:0;margin-left:auto}
  .kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:16px}
  .kpi{background:var(--panel);border:1px solid var(--rule);border-radius:12px;padding:14px 16px;
    box-shadow:var(--sh-1);transition:transform .2s,box-shadow .2s}
  .kpi:hover{transform:translateY(-2px);box-shadow:var(--sh-2)}
  .kpi .k{display:flex;align-items:center;gap:7px;font:500 12.5px var(--sans);color:var(--ink-2)}
  .kpi .k i{width:8px;height:8px;border-radius:3px}
  .kpi .v{font:700 26px/1.3 var(--sans);letter-spacing:-.5px;margin-top:4px;font-variant-numeric:tabular-nums}
  .kpi .v small{font:500 12px var(--sans);color:var(--ink-3);letter-spacing:0;margin-left:5px;font-weight:500}
  .kpi .meter{height:4px;border-radius:99px;background:var(--gray-soft);margin-top:9px;overflow:hidden}
  .kpi .meter i{display:block;height:100%;border-radius:99px;width:0;animation:metergrow 1s .4s cubic-bezier(.22,.9,.3,1) forwards}
  @keyframes metergrow{to{width:var(--w)}}
  section{padding:26px 0;border-top:1px solid var(--rule)}
  section:first-of-type{border-top:0}
  /* hash 路由视图:每个 tab/菜单项是独立页面,同一时刻只显示一个;切换带入场动效 */
  .view{display:none}
  .view.on{display:block;animation:viewfade .32s cubic-bezier(.22,.9,.3,1)}
  @keyframes viewfade{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
  @media (prefers-reduced-motion:reduce){.view.on{animation:none}}
  .stack i{transition:filter .15s;cursor:default}
  .stack i:hover{filter:brightness(1.14)}
  /* 长表滚动时钉住表头(pagebar 高约 110px) */
  .view th{position:sticky;top:151px;background:var(--panel);z-index:5} /* 顶栏 55 + 页签栏 96,粘低了会被页签栏盖住半截 */
  h2{font:600 16px/1.4 var(--sans);margin:0 0 4px;display:flex;align-items:center;gap:10px;flex-wrap:wrap}
  .sub{font-size:13px;color:var(--ink-2);margin:0 0 16px;max-width:64em}
  .note{font-size:12.5px;line-height:1.7;color:var(--ink-2);margin:14px 0 0;padding:12px 14px;
    background:var(--panel);border:1px solid var(--rule);border-radius:10px}
  .note b{color:var(--ink);font-weight:600}
  .note code{font:12px var(--mono)}
  .badge{font:600 11px var(--mono);color:var(--blue-2);background:var(--blue-soft);border-radius:99px;padding:2px 9px}
  .tags{display:inline-flex;gap:4px;flex-wrap:wrap;margin-left:6px;vertical-align:2px}
  .panel{background:var(--panel);border:1px solid var(--rule);border-radius:12px;box-shadow:var(--sh-1);overflow:clip} /* hidden 会让卡片成为 sticky 表头的滚动参照,表头被推到表格中间;clip 同样裁圆角但不产生滚动容器 */
  .statline{display:flex;flex-wrap:wrap;gap:0 26px;margin:0 0 14px;font-size:13px;color:var(--ink-2)}
  .statline span{font:600 13.5px var(--mono);color:var(--ink)}
  .stack{display:flex;height:30px;width:100%;border:1px solid var(--rule);background:var(--panel);border-radius:8px;overflow:hidden}
  .stack i{display:block;height:100%}
  .stack i+i{border-left:1px solid var(--gap)}
  .ticks{display:flex;width:100%;margin-top:0}
  .tick{position:relative;padding:9px 0 0}
  .tick::before{content:"";position:absolute;left:0;top:0;width:1px;height:7px;background:var(--rule)}
  .tick .k{display:block;font:600 12.5px/1.3 var(--sans);padding-left:8px;white-space:nowrap}
  .tick .v{display:block;font:11px/1.4 var(--mono);color:var(--ink-2);padding-left:8px;white-space:nowrap}
  .tick.low{padding-top:50px}
  .tick.low::before{height:48px}
  .k-done{color:var(--ink-3)} .k-active{color:var(--active)} .k-open{color:var(--open)} .k-blocked{color:var(--blocked)}
  /* separate+0 间距:collapse 和 th 的 position:sticky 在 Chromium 冲突,粘住后边框/格子错位 */
  table{width:100%;border-collapse:separate;border-spacing:0;font-size:13.5px}
  th{text-align:left;font:500 11px/1.4 var(--mono);color:var(--ink-3);letter-spacing:.05em;padding:9px 12px 9px 0;
    border-bottom:1px solid var(--rule);white-space:nowrap;text-transform:uppercase;background:transparent}
  th.num,td.num{text-align:right;padding-right:14px}
  td{padding:10px 12px 10px 0;border-bottom:1px solid var(--rule-2);vertical-align:middle}
  tr:hover td{background:var(--row-hover)}
  td.lbl{font:600 12px var(--mono);color:var(--ink-2);white-space:nowrap;width:44px}
  td.spec{font:600 12px var(--mono);color:var(--ink-2);white-space:nowrap;width:130px}
  td.t{max-width:0;width:100%}
  td.t a{display:inline-block;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;vertical-align:bottom}
  td.meta{font:12px var(--mono);color:var(--ink-2);white-space:nowrap}
  .st{display:inline-flex;align-items:center;gap:6px;height:21px;padding:0 9px;border-radius:99px;font:600 11.5px/1 var(--sans);white-space:nowrap}
  .st::before{content:"";width:6px;height:6px;border-radius:50%;background:currentColor;opacity:.85}
  .st-open{color:var(--open);background:var(--blue-soft)}
  .st-active{color:var(--active);background:var(--amber-soft)}
  .st-blocked{color:var(--blocked);background:var(--amber-soft)}
  .st-done{color:var(--done);background:var(--green-soft)}
  tr.r-done td.t a{color:var(--ink-2)}
  tr.r-done td.lbl{color:var(--ink-3)}
  .unlocks{font:600 13px var(--mono);color:var(--open)}
  .unlocks-0{font:13px var(--mono);color:var(--ink-3);font-weight:400}
  .spec-head{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin:26px 0 6px;padding:12px 16px;
    background:var(--panel);border:1px solid var(--rule);border-radius:12px 12px 0 0;border-bottom:0}
  .spec-head h3{font:600 15px/1.3 var(--sans);margin:0;display:flex;align-items:center}
  .spec-head h3:focus-within button.copy-btn{outline:2px solid var(--open);outline-offset:3px}
  .spec-head h3 a{color:inherit;border-bottom:1px dotted var(--rule)}
  .spec-head h3 a:hover{color:var(--open);border-bottom-color:var(--open)}
  .share-wrap{position:relative;display:inline-block;margin-left:8px}
  .share-btn{font:600 11px/1 var(--mono);color:var(--ink-3);background:none;border:1px solid var(--rule);border-radius:99px;padding:3px 9px;cursor:pointer}
  .share-btn:hover{color:var(--open);border-color:var(--open)}
  .share-menu{display:none;position:absolute;top:calc(100% + 4px);left:0;background:var(--panel);border:1px solid var(--rule);border-radius:8px;padding:4px;z-index:40;min-width:130px;box-shadow:var(--sh-2)}
  .share-wrap.open .share-menu,.share-wrap:focus-within .share-menu{display:flex;flex-direction:column}
  .share-menu button{all:unset;font:600 12px/1 var(--sans);color:var(--ink);padding:7px 10px;border-radius:5px;cursor:pointer;white-space:nowrap}
  .share-menu button:hover{background:var(--row-hover);color:var(--open)}
  .mmd .share-wrap{position:absolute;right:52px;top:0;margin:0}
  .toast{position:fixed;left:50%;bottom:28px;transform:translateX(-50%);background:var(--ink);color:#fff;border:0;border-radius:8px;padding:9px 16px;font:600 13px var(--sans);opacity:0;transition:opacity .2s;z-index:60;pointer-events:none}
  .toast.show{opacity:1}
  .toast.err{background:var(--danger)}
  .errbadge{margin-right:84px;font:600 12px var(--sans);color:#fff;background:var(--danger);border:0;border-radius:99px;padding:6px 12px;cursor:pointer}
  .errpanel{position:fixed;right:18px;top:52px;z-index:61;width:min(560px,92vw);max-height:60vh;overflow:auto;background:var(--panel);border:1px solid var(--rule);border-radius:10px;box-shadow:var(--sh-1);padding:12px}
  .errpanel pre{margin:0 0 10px;white-space:pre-wrap;word-break:break-all;font:12px var(--mono);color:var(--ink)}
  .copy-btn{font:inherit;line-height:1;color:var(--ink-3);background:none;border:0;padding:0 0 0 5px;cursor:pointer;vertical-align:-1px}
  .copy-btn:hover{color:var(--open)}
  .copy-btn svg{display:block}
  .copy-btn.copied{color:var(--open);font:600 12px/1 var(--sans)}
  .spec-head .kind{font-size:12px;color:var(--ink-2);border:1px solid var(--rule);padding:2px 8px;border-radius:99px;text-decoration:none;background:var(--row-hover);cursor:default}
  .spec-head a.kind:hover{color:var(--open);border-color:var(--open)}
  .spec-head .cnt{font-size:12px;color:var(--ink-2);margin-left:auto;font-family:var(--mono);white-space:nowrap}
  .spec-head .kind.tbd{color:var(--active);border-color:var(--active);background:var(--amber-soft)}
  .spec-head .kind.ok{color:var(--done);border-color:var(--done);background:var(--green-soft)}
  .minibar{display:flex;height:8px;width:100%;margin:0 0 0;background:var(--row-hover);border:1px solid var(--rule-2);border-radius:0 0 0 0;overflow:hidden}
  .minibar i{display:block;height:100%}
  .minibar i+i{border-left:1px solid var(--gap)}
  .minicap{display:flex;justify-content:space-between;gap:10px;font:12px var(--mono);color:var(--ink-2);
    padding:8px 16px;background:var(--panel);border:1px solid var(--rule);border-top:0}
  .mmd{margin:0;text-align:center;font:12px/1.5 var(--mono);overflow-x:auto;position:relative;
    background:var(--panel);border:1px solid var(--rule);border-top:0;padding:14px 8px 18px}
  .minicap+.mmd{border-top:0}
  .mmd svg text,#mmdStage svg text{font-weight:600}
  .mmd svg{max-width:100%}
  .mmd-zoom{position:absolute;right:0;top:0;font:600 11px/1 var(--sans);color:var(--ink-2);background:var(--panel);border:1px solid var(--rule);border-radius:4px;padding:4px 8px;cursor:pointer;z-index:2}
  .mmd-zoom:hover{color:var(--open);border-color:var(--open)}
  .mmd button.mmd-zoom:nth-of-type(1){right:0}
  .mmd button.mmd-zoom:nth-of-type(2){right:58px}
  .mmd button.mmd-zoom:nth-of-type(3){right:122px}
  .mmd-viewer{position:fixed;inset:0;z-index:50;background:color-mix(in srgb,var(--bg) 92%,transparent);backdrop-filter:blur(4px);display:none;align-items:center;justify-content:center;flex-direction:column;gap:10px}
  .mmd-viewer.open{display:flex}
  .mmd-viewer .stage{flex:1;width:100%;overflow:hidden;cursor:grab;touch-action:none}
  .mmd-viewer .stage.dragging{cursor:grabbing}
  .mmd-viewer svg{max-width:none;transform-origin:0 0}
  .mmd-viewer .hint{font:12px var(--sans);color:var(--ink-2);padding:10px 0 14px}
  .mmd-viewer .close{position:absolute;right:18px;top:14px;font:600 12px/1 var(--sans);color:var(--ink-2);background:var(--panel);border:1px solid var(--rule);border-radius:99px;padding:6px 13px;cursor:pointer}
  .mmd-viewer .close:hover{color:var(--open);border-color:var(--open)}
  .mmd path.flowchart-link,.mmd-viewer path.flowchart-link{stroke:var(--ink-3)!important}
  .mmd marker path,.mmd-viewer marker path{fill:var(--ink-3)!important;stroke:var(--ink-3)!important}
  .mmd .edgeLabel,.mmd-viewer .edgeLabel,.mmd .edgeLabel text,.mmd-viewer .edgeLabel text{fill:var(--ink-2)}
  .empty{font-size:13px;color:var(--ink-2);padding:14px 16px;border:1.5px dashed var(--rule);border-radius:10px;display:flex;gap:9px;align-items:center}
  .empty .ok{color:var(--done);font-weight:700}
  .docrow{display:flex;align-items:center;gap:11px;padding:10px 4px;border-bottom:1px solid var(--rule-2);
    color:var(--ink);transition:background .12s}
  .docrow:hover{background:var(--row-hover)}
  .docrow .ico{width:30px;height:30px;border-radius:8px;display:grid;place-items:center;flex-shrink:0;
    font:700 10px var(--mono);background:var(--green-soft);color:var(--done)}
  .docrow .ico.res{background:var(--amber-soft);color:var(--active)}
  .docrow .t{font:600 13.5px var(--sans);line-height:1.35;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .docrow .m{font:400 11.5px var(--mono);color:var(--ink-3)}
  .docrow .sz{margin-left:auto;font:500 11.5px var(--mono);color:var(--ink-3);white-space:nowrap}
  .filelist{list-style:none;margin:14px 0 0;padding:0}
  .filelist li{font:13px var(--mono);padding:8px 0;border-bottom:1px solid var(--rule-2)}
  footer{border-top:1px solid var(--rule);margin-top:34px;padding:20px 0 10px;font-size:12.5px;line-height:1.75;color:var(--ink-2)}
  .theme-btn{position:fixed;right:18px;top:11px;z-index:30;font:600 12px/1 var(--sans);color:var(--ink-2);background:var(--panel);border:1px solid var(--rule);border-radius:99px;padding:7px 13px;cursor:pointer;box-shadow:var(--sh-1)}
  .theme-btn:hover{color:var(--open);border-color:var(--open)}
  .dangling{color:var(--danger)}
  /* 页内文件预览:居中弹窗 */
  .pv-wrap{position:fixed;inset:0;z-index:55;background:color-mix(in srgb,var(--ink) 32%,transparent);
    backdrop-filter:blur(4px);display:none;align-items:center;justify-content:center}
  .pv-wrap.open{display:flex}
  .pv-card{width:97vw;height:96vh;background:var(--panel);
    border:1px solid var(--rule);border-radius:14px;overflow:hidden;
    box-shadow:0 24px 70px rgba(28,43,58,.3);display:flex;flex-direction:column;
    animation:pvslide .28s cubic-bezier(.22,.9,.3,1)}
  @keyframes pvslide{from{transform:translateY(14px) scale(.98);opacity:0}to{transform:none;opacity:1}}
  .pv-head{display:flex;align-items:center;gap:12px;padding:13px 20px;border-bottom:1px solid var(--rule);flex-shrink:0;position:relative;z-index:1}
  .pv-head .t{font:600 14px var(--mono);min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .pv-head .raw{font:500 12px var(--sans);color:var(--ink-2);white-space:nowrap}
  .pv-head .close{margin-left:auto;font:600 12px/1 var(--sans);color:var(--ink-2);background:var(--panel);
    border:1px solid var(--rule);border-radius:99px;padding:6px 13px;cursor:pointer;flex-shrink:0}
  .pv-head .close:hover{color:var(--open);border-color:var(--open)}
  .pv-body{flex:1;overflow-y:auto;padding:6px 8px;font:14px/1.75 var(--sans);color:var(--ink)}
  .pv-body h1,.pv-body h2,.pv-body h3,.pv-body h4{font:600 20px/1.4 var(--sans);margin:22px 0 8px;letter-spacing:-.2px}
  .pv-body h1{font-size:24px}.pv-body h2{font-size:19px}.pv-body h3{font-size:16px}.pv-body h4{font-size:14px;color:var(--ink-2)}
  .pv-body h1:first-child,.pv-body h2:first-child,.pv-body h3:first-child{margin-top:0}
  .pv-body p{margin:10px 0}
  .pv-body ul,.pv-body ol{margin:10px 0;padding-left:24px}
  .pv-body li{margin:3px 0}
  .pv-body li input[type=checkbox]{margin-right:7px;vertical-align:-1px}
  .pv-body code{font:12.5px var(--mono);background:var(--gray-soft);border:1px solid var(--rule-2);
    border-radius:5px;padding:1px 5px}
  .pv-body pre{background:var(--row-hover);border:1px solid var(--rule);border-radius:10px;
    padding:12px 10px;overflow-x:auto;margin:14px 0}
  .pv-body pre code{background:none;border:0;padding:0;font-size:12.5px;line-height:1.6}
  .pv-body blockquote{margin:12px 0;padding:2px 14px;border-left:3px solid var(--rule-2);color:var(--ink-2)}
  .pv-frame{display:block;width:100%;height:calc(100% - 4px);border:1px solid var(--rule);border-radius:10px;background:#fff}
  .pv-img{display:block;max-width:100%;max-height:calc(100% - 4px);margin:0 auto;border-radius:10px}
  .pv-body video{display:block;max-width:100%;max-height:calc(100% - 4px);margin:0 auto;border-radius:10px;background:#000}
  .pv-fallback{color:var(--ink-2)}
  .pv-body table{width:auto;max-width:100%;border-collapse:collapse;margin:14px 0;font-size:13px}
  .pv-body th{border:1px solid var(--rule);border-bottom-width:2px;padding:7px 12px;background:var(--row-hover)}
  .pv-body td{border:1px solid var(--rule);padding:6px 12px}
  .pv-body hr{border:0;border-top:1px solid var(--rule);margin:20px 0}
  .pv-body a{color:var(--open)}
  @media (max-width:960px){.app{grid-template-columns:1fr}.side{display:none}.kpis{grid-template-columns:repeat(2,1fr)}
    .pagebar{top:0}.search{min-width:0;flex:1}}
  /* 决策档案·变更审计流:日存根 + 变更卡 + 原文块(内容点开才解析,见 ledger 脚本) */
  .mstats{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin:0 0 22px}
  .mstat{background:var(--panel);border:1px solid var(--rule);border-radius:11px;padding:12px 15px}
  .mstat b{display:block;font:300 24px/1.15 var(--mono);letter-spacing:-.5px}
  .mstat span{font:500 10.5px var(--mono);color:var(--ink-3);letter-spacing:.06em}
  .mstat.blue b{color:var(--open)} .mstat.red b{color:#B4453A}
  .mstub{margin-bottom:12px;opacity:0;transform:translateY(12px)}
  .mstub.rise{animation:mstubin .45s cubic-bezier(.2,.7,.2,1) forwards}
  @keyframes mstubin{to{opacity:1;transform:none}}
  .mhead{width:100%;display:flex;align-items:center;gap:14px;padding:13px 17px;
    background:var(--panel);border:1px solid var(--rule);border-radius:11px;cursor:pointer;
    font:inherit;text-align:left;transition:border-color .16s,box-shadow .16s}
  .mhead:hover{border-color:#C9D8EC;box-shadow:0 2px 10px rgba(28,60,110,.06)}
  .mstub.open .mhead{border-bottom-left-radius:0;border-bottom-right-radius:0}
  .mhead .d{font:700 14.5px var(--mono);letter-spacing:-.2px}
  .mhead .cnt{font:500 11px var(--mono);color:var(--ink-3)}
  .mhead a{margin-left:auto;font:500 11.5px var(--mono);color:var(--open)}
  .mhead .chev{width:15px;height:15px;color:var(--ink-3);transition:transform .2s;flex-shrink:0}
  .mstub.open .chev{transform:rotate(180deg)}
  .mbody{display:none;background:var(--panel);border:1px solid var(--rule);border-top:0;
    border-radius:0 0 11px 11px;padding:8px 14px 14px}
  .mstub.open .mbody{display:block;animation:viewfade .3s ease}
  .secmark{display:flex;align-items:center;gap:8px;margin:14px 2px 9px;font:600 12.5px var(--sans);color:var(--ink-2)}
  .secmark::before{content:"";width:5px;height:5px;border-radius:50%;background:var(--ink-3)}
  .dc{border:1px solid var(--rule);border-radius:11px;padding:13px 15px;margin:9px 0;
    background:linear-gradient(180deg,#FBFCFE,transparent)}
  .dc:hover{border-color:#C9D8EC}
  .ostamp{display:inline-flex;align-items:center;gap:6px;font:600 10.5px var(--mono);color:#B4453A;
    background:#FBEDEA;border:1px solid #F0D4CF;border-radius:7px;padding:4px 10px;margin-bottom:9px}
  .dc .diff{display:grid;grid-template-columns:1fr 1fr;border:1px solid var(--rule-2);
    border-radius:9px;overflow:hidden;margin:3px 0 9px}
  .dc .diff .was{background:#FBEDEA}.dc .diff .now{background:#E7F4EC}
  .dc .diff .cell{padding:10px 13px;font:400 12.5px/1.62 var(--sans);color:#6B4A44}
  .dc .diff .cell.now{color:#2E5741}
  .dc .diff .cell b{display:block;font:600 10px var(--mono);letter-spacing:.12em;margin-bottom:5px;color:var(--ink-3)}
  .dc .diff .cell.was s{opacity:.8}
  .dc .diff.solo{grid-template-columns:1fr}
  .dc .quote{display:flex;gap:9px;background:var(--bg);border-left:3px solid var(--open);
    border-radius:0 8px 8px 0;padding:8px 12px;margin:0 0 8px;font:400 12.5px/1.58 var(--sans);color:var(--ink-2)}
  .dc .quote::before{content:"我说";font:600 10px/1.9 var(--mono);color:var(--open);flex-shrink:0}
  .dc .why{display:flex;gap:8px;font:400 11.5px/1.6 var(--sans);color:var(--ink-3)}
  .dc .why::before{content:"为什么";font:600 10px/1.8 var(--mono);letter-spacing:.1em;flex-shrink:0}
  .dc .why .kl{color:#A0524A}
  .dc .why .kl::before{content:" · 否掉了";font:600 10px var(--mono)}
  .filebox{margin:18px 0 4px;padding:14px 16px;background:var(--panel);border:1px solid var(--rule);border-radius:11px}
  .filebox h4{display:flex;align-items:center;gap:9px;font:600 13.5px var(--sans);margin:0 0 10px}
  .filebox .badge{font:500 10.5px var(--mono);color:var(--ink-3);background:var(--bg);
    border:1px solid var(--rule);border-radius:99px;padding:2px 9px}
  .fbox-list{display:flex;flex-wrap:wrap;gap:7px;align-items:flex-start}
  .filebox h4 .cnt{margin-left:auto;font:500 11px var(--mono);color:var(--ink-3);white-space:nowrap}
  .fdir{width:100%}
  .fdir summary{display:inline-flex;align-items:center;gap:5px;height:26px;padding:0 11px;
    background:var(--row-hover,#F8FAFD);border:1px solid var(--rule);border-radius:8px;
    font:500 11.5px var(--mono);color:var(--ink-2);cursor:pointer;list-style:none;transition:all .15s}
  .fdir summary::-webkit-details-marker{display:none}
  .fdir summary::before{content:"▣";font-size:10px;color:var(--ink-3)}
  .fdir summary:hover{border-color:var(--open);color:var(--open)}
  .fdir[open] summary{color:var(--open);border-color:var(--open)}
  .fdir-list{display:flex;flex-wrap:wrap;gap:7px;padding:8px 0 2px 10px;
    border-left:2px solid var(--rule-2);margin:6px 0 4px}
  .demos{margin:16px 0 6px}
  .demos h4{display:flex;align-items:center;gap:9px;font:600 13.5px var(--sans);margin:0 0 10px}
  .demos .badge{font:500 10.5px var(--mono);color:var(--ink-3);background:var(--bg);
    border:1px solid var(--rule);border-radius:99px;padding:2px 9px}
  .demogrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(215px,1fr));gap:11px}
  .demos-skip{margin:8px 0 0;font:500 11.5px var(--sans);color:var(--ink-3)}
  .democard{display:flex;flex-direction:column;background:var(--panel);border:1px solid var(--rule);
    border-radius:11px;overflow:hidden;text-decoration:none;transition:transform .18s,border-color .18s,box-shadow .18s}
  .democard:hover{transform:translateY(-2px);border-color:#C9D8EC;box-shadow:0 6px 18px rgba(28,60,110,.1)}
  .dthumb{display:grid;place-items:center;aspect-ratio:16/10;background:
    linear-gradient(135deg,var(--bg),#E9F0F8);border-bottom:1px solid var(--rule);overflow:hidden}
  .dthumb img{width:100%;height:100%;object-fit:cover;display:block}
  .dthumb iframe{width:1280px;height:800px;border:0;transform:scale(.168);transform-origin:0 0;
    pointer-events:none}  /* 1280×800 缩到 215×134,活渲染卡面;点击由外层卡片接管 */
  .dthumb i{font-style:normal;font-size:22px;color:var(--ink-3)}
  .dname{font:600 12.5px/1.4 var(--sans);color:var(--ink);padding:8px 11px 1px;
    overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .dmeta{font:500 10.5px var(--mono);color:var(--ink-3);padding:0 11px 9px}
  .chipf{display:inline-flex;align-items:center;gap:5px;height:26px;padding:0 11px;
    background:var(--panel);border:1px solid var(--rule);border-radius:8px;
    font:500 11.5px var(--mono);color:var(--ink-2);transition:all .15s}
  .chipf:hover{border-color:var(--open);color:var(--open)}
  .raw{background:var(--bg);border:1px dashed var(--rule);border-radius:10px;padding:11px 14px;margin:9px 0}
  .raw .rl{font:600 10px var(--mono);color:var(--ink-3);letter-spacing:.12em;margin-bottom:7px}
  .raw pre{white-space:pre-wrap;word-break:break-word;margin:0;font:400 12px/1.68 var(--mono);color:var(--ink-2)}
  .mzero{font:600 11px var(--mono);color:#b5813a;background:#FBF3E4;border:1px solid #EBDDBB;
    border-radius:7px;padding:5px 11px;display:inline-block;margin:4px 0 8px}
  /* 全局搜索:常驻入口按钮 + ⌘K 覆盖层 */
  .gsearch{flex:none;display:flex;align-items:center;gap:9px;height:34px;min-width:min(280px,30vw);
    background:var(--row-hover);border:1px solid var(--rule);border-radius:8px;padding:0 12px;
    color:var(--ink-3);font:400 13px var(--sans);cursor:pointer;transition:border-color .18s}
  .gsearch:hover{border-color:var(--open);color:var(--ink-2)}
  .gsearch kbd{margin-left:auto;font:600 10.5px var(--mono);color:var(--ink-3);background:var(--panel);
    border:1px solid var(--rule);border-radius:5px;padding:2px 5px}
  .s-wrap{position:fixed;inset:0;background:rgba(10,14,18,.5);z-index:80;display:none;
    align-items:flex-start;justify-content:center;padding:9vh 16px 16px}
  .s-wrap.open{display:flex}
  .s-card{width:min(760px,100%);max-height:80vh;display:flex;flex-direction:column;
    background:var(--panel);border:1px solid var(--rule-2);border-radius:14px;
    box-shadow:0 18px 50px rgba(0,0,0,.35);overflow:hidden}
  .s-bar{display:flex;align-items:center;gap:9px;padding:11px 14px;border-bottom:1px solid var(--rule)}
  .s-bar svg{opacity:.7;flex:none}
  .s-bar input[type=text]{flex:1;min-width:0;border:0;background:none;outline:0;
    font:500 14px var(--sans);color:var(--ink)}
  .s-bar input[type=text]::placeholder{color:var(--ink-3)}
  .s-re{display:inline-flex;align-items:center;gap:4px;font:600 11px var(--mono);
    color:var(--ink-3);cursor:pointer;white-space:nowrap}
  .s-bar kbd{font:600 10.5px var(--mono);color:var(--ink-3);background:var(--row-hover);
    border:1px solid var(--rule);border-radius:5px;padding:2px 5px}
  .s-results{flex:1;overflow-y:auto;padding:6px 8px}
  .s-hint{font:500 12.5px var(--sans);color:var(--ink-3);padding:12px 10px}
  .s-item{padding:7px 10px;border-radius:9px;cursor:pointer}
  .s-item:hover{background:var(--row-hover)}
  .s-item.static,.s-item.static:hover{cursor:default;background:none}
  .s-top{display:flex;align-items:center;gap:8px;min-width:0}
  .s-path{font:500 12px var(--mono);color:var(--ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .s-dim{font:600 10px var(--mono);border-radius:99px;padding:1px 8px;flex:none}
  .s-dim.folder{color:var(--blue-2);background:var(--blue-soft)}
  .s-dim.file{color:#8a6d2f;background:var(--amber-soft)}
  .s-dim.content{color:var(--ink-3);background:var(--gray-soft)}
  .s-line{display:flex;gap:9px;padding:1px 0 1px 14px;font:400 12px/1.7 var(--mono);color:var(--ink-2)}
  .s-line .n{flex:none;min-width:26px;text-align:right;color:var(--ink-3);user-select:none}
  .s-line .t{word-break:break-word;white-space:pre-wrap}
  .s-line.hit .t{color:var(--ink)}
  .s-results mark{background:var(--amber-soft);color:inherit;border-radius:2px;padding:0 1px}
  .s-more{margin:3px 0 0 14px;border:0;background:none;cursor:pointer;
    font:500 11.5px var(--mono);color:var(--open);padding:0}
  .s-more:hover{text-decoration:underline}
  /* 预览跳转定位:md 块锚点与 pre 行锚点的命中高亮 */
  .pv-body pre .sl{display:block}
  .s-hl{background:var(--amber-soft);outline:1px solid #d8b97a;border-radius:5px}
  .s-flash{background:var(--amber-soft);outline:1px solid #d8b97a;border-radius:5px;transition:background 1.2s}
"""

def esc(s: str) -> str:
    return html.escape(s, quote=True)


def clip(text: str, n: int) -> str:
    text = text.replace('"', "'")
    return text if len(text) <= n else text[: n - 1] + "…"


def rel(source: str, scratch: Path) -> str:
    return os.path.relpath(source, scratch)


def ledger_counts(text: str) -> tuple[int, int]:
    """一天账本的 (规整决策行数, 其余非空行数)。规整行 = '- 改成:' 开头。"""
    dec = raw = 0
    for line in text.splitlines():
        if not line.strip():
            continue
        if line.lstrip("- ").startswith("改成:") or line.lstrip("- ").startswith("改成："):
            dec += 1
        else:
            raw += 1
    return dec, raw

def scan_index(scratch: Path) -> tuple[list[Path], list[Path], list[Path]]:
    """入口目录索引:顶层 memory/ 与 research/ 的 markdown、report/ 的一次性
    报告(递归,含 <feature>/ 子层),按改动时间倒序。

    三处目录都是历史账本,只列文件名不解析状态;目录不存在就返回空列表。
    """
    def ls(d: Path) -> list[Path]:
        if not d.is_dir():
            return []
        items = [(-st.st_mtime, p) for p in d.glob("*.md")
                 if (st := file_stat(p)) is not None]
        return [p for _, p in sorted(items)]

    def lsr(d: Path) -> list[Path]:
        # report/ 按 <feature>/ 子目录归档,递归收全部文件
        if not d.is_dir():
            return []
        items = [(-st.st_mtime, p) for p in d.rglob("*") if p.is_file()
                 if (st := file_stat(p)) is not None]
        return [p for _, p in sorted(items)]

    return ls(scratch / "memory"), ls(scratch / "research"), lsr(scratch / "report")


def copy_btn(name: str, what: str = "feature 名称") -> str:
    """Small icon button next to an id/name; copies `name` on click."""
    icon = (
        "<svg width='12' height='12' viewBox='0 0 16 16' fill='none' "
        "stroke='currentColor' stroke-width='1.5' stroke-linejoin='round'>"
        "<rect x='5' y='5' width='8' height='8' rx='1.5'></rect>"
        "<path d='M11 5V3.5A1.5 1.5 0 0 0 9.5 2h-6A1.5 1.5 0 0 0 2 3.5v6A1.5 1.5 0 0 0 3.5 11H5'></path></svg>"
    )
    return (
        f"<button type='button' class='copy-btn' data-copy-spec='{esc(name)}' "
        f"aria-label='复制{esc(what)} {esc(name)}' title='复制{esc(what)}'>{icon}</button>"
    )


def task_link(task: Task, scratch: Path, pv_files: dict[str, str]) -> str:
    if task.source:
        k = rel(task.source, scratch)
        # 与 chipf 同口径:未嵌入正文的源文件回退新标签,标题后补 ↗
        mark = "" if k in pv_files else " ↗"
        return (
            f'<a href="{esc(k)}" target="_blank" '
            f'rel="noopener">{esc(task.title)}{mark}</a>'
        )
    return esc(task.title)


def stacked_bar(total: int, counts: dict[str, int], height_css: str) -> tuple[str, str]:
    """One stacked band; returns (band html, tick html). Widths are data-driven."""
    fills = {
        DONE: "var(--done-fill)",
        ACTIVE: "var(--active-fill)",
        OPEN: "var(--open-fill)",
        BLOCKED: "var(--blocked-fill)",
    }
    order = [DONE, ACTIVE, OPEN, BLOCKED]
    band, ticks = [], []
    for status in order:
        n = counts.get(status, 0)
        if not n:
            continue
        pct = round(n * 100 / total, 2)
        band.append(
            f'<i style="width:{pct}%;background:{fills[status]}" '
            f'title="{STATUS_LABEL[status]} {n} 张 · {round(pct)}%"></i>'
        )
        low = ' low' if pct < 6 else ""
        ticks.append(
            f'<div class="tick{low}" style="width:{pct}%">'
            f'<span class="k k-{STATUS_CLASS[status]}">{STATUS_LABEL[status]} {n}</span>'
            f'<span class="v">{round(pct)}%</span></div>'
        )
    return "".join(band), "".join(ticks)


def mermaid_graph(effort: "Effort") -> str:
    """Mermaid flowchart of this effort's tickets: every ticket is a node
    (isolated ones included), blocking edges are arrows. '' when no ticket
    has an id. Colours are a safe base; the page repaints them per theme."""
    nodes = {t.key: t for t in effort.tasks if t.tid}
    if not nodes:
        return ""
    ids = {k: f"n{i}" for i, k in enumerate(nodes)}
    # mermaid's parser rejects var(--x) in linkStyle/classDef, so hex only here.
    lines = [
        "graph TD",
        "classDef done fill:#7ba888",
        "classDef active fill:#c08a3e",
        "classDef open fill:#2f6fb5",
        "classDef blocked fill:#c9968c",
        "classDef tbd stroke-dasharray:5 5",
    ]
    for key, t in nodes.items():
        label = f"{clip(t.tid, 12)} · {mmd_label(t.title)}"
        lines.append(f'{ids[key]}["{label}"]:::{STATUS_CLASS[t.status]}')
        if not t.from_file:
            lines.append(f"class {ids[key]} tbd")
    cyc = {frozenset(e) for e in effort.cycle_edges}
    edge_i = 0
    for a, b in effort.edges:
        if a not in ids or b not in ids:
            continue
        arrow = "-.->" if frozenset((a, b)) in cyc else "-->"
        lines.append(f"{ids[a]} {arrow} {ids[b]}")
        if arrow == "-.->":
            lines.append(f"linkStyle {edge_i} stroke:#b5813a")
        edge_i += 1
    if edge_i == 0:
        # 全孤立时 dagre 把节点摞成一竖条;按 ⌈√n⌉ 列切隐形链(~~~)摊成网格
        cols = int(len(nodes) ** 0.5)
        if cols * cols < len(nodes):
            cols += 1
        keys = list(nodes)
        for i in range(len(keys) - cols):
            lines.append(f"{ids[keys[i]]} ~~~ {ids[keys[i + cols]]}")
    return "\n".join(lines)


def design_gallery(effort: "Effort", scratch: Path) -> list[str]:
    """设计样例区:每个 design-demos/ 目录一组(相对路径标来源),组内 html/图片
    各一张卡,同名 png(-v2 等后缀)当封面;混入的非设计文件不渲染卡片,折叠一行计数。"""
    out: list[str] = []
    for ddir in effort.design_dirs:
        try:
            files = sorted((-st.st_mtime, p) for p in ddir.iterdir() if p.is_file()
                           if (st := file_stat(p)) is not None)
        except OSError as e:
            log_error("render.design_dir", e, str(ddir))
            continue
        if not files:
            continue
        label = ddir.relative_to(effort.path).as_posix()
        cards = []
        others = 0
        for _, p in files:
            st = file_stat(p)
            if st is None:
                continue
            if p.suffix.lower() not in DESIGN_EXTS:
                others += 1
                continue
            # html 样例:卡面就是活渲染(iframe 缩放铺满,lazy 到可视区才加载)
            if p.suffix.lower() == ".html":
                face = (
                    f"<iframe src='{esc(rel(str(p), scratch))}' title='{esc(p.stem)}' "
                    f"loading='lazy' scrolling='no' tabindex='-1'></iframe>"
                )
            else:
                face = f"<img src='{esc(rel(str(p), scratch))}' alt='' loading='lazy'>"
            plabel = p.stem
            if p.suffix.lower() in ('.md', '.html', '.htm'):
                extracted = display_title(p)
                # 提到标题才替换展示;没有就维持原来的 stem
                plabel = extracted if extracted != p.name else p.stem
            cards.append(
                f"<a class='democard' href='{esc(rel(str(p), scratch))}' target='_blank' rel='noopener'>"
                f"<span class='dthumb'>{face}</span>"
                f"<span class='dname'>{esc(plabel)}</span>"
                f"<span class='dmeta'>{p.suffix.lstrip('.').lower()} · {st.st_size // 1024 or 1}K</span></a>"
            )
        head = f"<div class='demos'><h4>设计样例 <span class='badge'>{esc(label)}/ · {len(cards)}</span></h4>"
        if not cards:
            # 只有非设计文件:没有卡可看,折叠行兜底,不让文件隐身
            out += [head, f"<p class='demos-skip'>{others} 个非设计文件未展示</p></div>"]
            continue
        out += [head, f"<div class='demogrid'>{''.join(cards)}</div>"]
        if others:
            out.append(f"<p class='demos-skip'>{others} 个非设计文件未展示</p>")
        out.append("</div>")
    return out


def mmd_label(text: str, n: int = 40) -> str:
    """Title safe for a quoted mermaid node label: quotes/brackets/newlines out."""
    for bad, good in (('"', "'"), ("[", "（"), ("]", "）"), ("\n", " ")):
        text = text.replace(bad, good)
    return clip(text, n)


def headline(efforts: list[Effort]) -> str:
    tasks = [t for e in efforts for t in e.tasks]
    total = len(tasks)
    open_now = sorted(
        (t for t in tasks if t.status == OPEN),
        key=lambda t: (-t.unlocks, t.effort, t.tid),
    )
    if not total:
        return "没有扫到任何票。"
    if not open_now:
        return (
            f"{total} 张票，<em>没有一张现在能开工</em>——"
            "要么全做完了，要么都卡在别的票后面。"
        )
    head = open_now[0]
    if head.unlocks:
        tail = (
            f"；先做 <em>{esc(head.effort)} {esc(head.label)}</em>，"
            f"它一张解锁 {head.unlocks} 张。"
        )
    else:
        tail = "，做完都不会解锁别的票。"
    return f"{total} 张票里，<em>{len(open_now)} 张现在就能开工</em>{tail}"


def md_title(text: str, name: str) -> str:
    """md 展示标题:前 2KB、跳过 YAML frontmatter 与 ``` 围栏后,前 10 行内的
    h1;命中返回「h1（文件名）」,否则回退文件名。仅 md 文件适用。"""
    lines = text[:2048].split("\n")
    if lines and lines[0].strip() == "---":  # 跳过 YAML frontmatter
        i = 1
        while i < len(lines) and lines[i].strip() != "---":
            i += 1
        lines = lines[i + 1 :]
    in_fence = False
    for line in lines[:10]:
        s = line.strip()
        if s.startswith("```"):
            in_fence = not in_fence
            continue
        if in_fence:
            continue
        m = re.match(r"#\s+(.+)", s)
        if m:
            return f"{m.group(1).strip()}（{name}）"
    return name


def html_title(head: str, name: str) -> str:
    """html 展示标题:<head> 里的 <title> 优先,退第一个 <h1>(剥标签);
    都没有回退文件名。命中时形态与 md_title 一致:「标题（文件名）」。"""
    m = re.search(r"<title[^>]*>(.*?)</title>", head, re.I | re.S)
    text = re.sub(r"\s+", " ", m.group(1)).strip() if m else ""
    if not text:
        m = re.search(r"<h1[^>]*>(.*?)</h1>", head, re.I | re.S)
        if m:
            text = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", m.group(1))).strip()
    return f"{text}（{name}）" if text else name


_TITLE_CACHE: dict[tuple[str, int], str] = {}


def display_title(p: Path) -> str:
    """文件条目的展示标题:md 取 h1,html/htm 取 <title>(退 <h1>),其余原文件名。
    只读文件头 64KB,按 (路径, mtime) 缓存,同一份扫描内不重复读盘。"""
    suffix = p.suffix.lower()
    if suffix not in (".md", ".html", ".htm"):
        return p.name
    try:
        st = p.stat()
    except OSError as e:
        log_error("file_title.stat", e, str(p))
        return p.name
    key = (str(p), st.st_mtime_ns)
    hit = _TITLE_CACHE.get(key)
    if hit:
        return hit
    try:
        with p.open("r", encoding="utf-8", errors="replace") as fh:
            head = fh.read(65536)
    except OSError as e:
        log_error("file_title.read", e, str(p))
        return p.name
    title = md_title(head, p.name) if suffix == ".md" else html_title(head, p.name)
    _TITLE_CACHE[key] = title
    return title


def minify_html(doc: str) -> str:
    """输出压缩:保护 pre/script/style 内部,标签间空白与注释全去掉。"""
    parts = re.split(
        r"(<pre[^>]*>.*?</pre>|<script[^>]*>.*?</script>|<style>.*?</style>)",
        doc, flags=re.S,
    )
    out = []
    for i, seg in enumerate(parts):
        if i % 2 == 1:
            out.append(seg)
            continue
        seg = re.sub(r"<!--.*?-->", "", seg, flags=re.S)
        seg = re.sub(r">\s+<", "><", seg)
        seg = re.sub(r"\s{2,}", " ", seg)
        out.append(seg.strip())
    return "".join(out)


# 弹窗内做内置美化渲染的数据附件后缀
DATA_SUF = {".csv", ".tsv", ".json", ".yaml", ".yml"}
# 图片弹窗预览:按扩展名 MIME 表判定(实现选型:只查表不做魔数嗅探——表外的
# 伪图片扩展会落进下面的文本嗅探,同样不会误报)。表外文件做文本嗅探:前 8KB
# 无 NUL 字节且 utf-8 严格解码成功即算文本,原文进 tp-files;失败 = 二进制,
# 回退 ↗ 新标签。独立于 md 通道的预算按文件字节计,全部塞满时页面总大小
# (md 2MB + html 0.6MB + 图片 base64 后 ~1.9MB)封顶 ~5MB
IMG_MIME = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".svg": "image/svg+xml",
    ".webp": "image/webp",
    ".bmp": "image/bmp",
    ".ico": "image/x-icon",
    ".avif": "image/avif",
}
PV_HTML_BUDGET = 600_000
PV_IMG_BUDGET = 1_400_000
# 全文搜索索引的文本总量上限(字节):超限停止收录,页面搜索框附近提示
# 「索引不完整」。原实现无上限,大 .scratch 会把页面撑到不可读
SEARCH_TEXT_BUDGET = 4_000_000
# 视频/PDF 不进 tp-files/tp-imgs 通道、不吃预算:前端按扩展名直接用相对路径
# src/iframe 渲染(file:// 下 <video>/<iframe> 相对路径可用),渲染失败回退 ↗
# 必须显式跳过下面的文本嗅探:pdf 头 "%PDF-" 是 ASCII,utf-8 严格解码成功且
# 前 8KB 无 NUL,不跳过会被当文本收进 tp-files,弹窗显示原始字节而非渲染
PV_MEDIA_EXTS = {".mp4", ".m4v", ".mov", ".webm", ".pdf"}
# 搜索通道的目录黑名单:工具状态/依赖垃圾,不是用户产物,不进全文索引
PV_SEARCH_SKIP_DIRS = {"node_modules", ".git", ".ask-me"}

# 生成期预检:能读 + 文件头对得上扩展名,否则页面里预览会静默坏掉;只记日志不拦生成
MAGIC = {".pdf": (b"%PDF-",), ".png": (b"\x89PNG",), ".jpg": (b"\xff\xd8",),
         ".jpeg": (b"\xff\xd8",), ".gif": (b"GIF8",), ".webp": (b"RIFF",)}


def precheck_preview(p: Path) -> None:
    ext = p.suffix.lower()
    if ext not in MAGIC and ext not in PV_MEDIA_EXTS and ext != ".html":
        return
    try:
        with p.open("rb") as fh:
            head = fh.read(8192)
    except OSError as e:
        log_error("precheck.unreadable", e, str(p))
        return
    if ext in MAGIC and not head.startswith(MAGIC[ext]):
        log_error("precheck.bad_header", message=f"{ext} 文件头不符: {p}")
    elif ext == ".html":
        try:
            head.decode("utf-8")
        except UnicodeDecodeError as e:
            if e.start < len(head) - 4:  # 8KB 截断可能劈开多字节字符,只算中段
                log_error("precheck.bad_html", e, str(p))


def ticket_tags(t: "Task") -> str:
    """票面 frontmatter 四字段的徽章行:label / Status / Type / Blocked by。
    空值与「无」不渲染;title 写全「字段名: 值」方便悬停识别。"""
    parts: list[str] = []
    if t.labels:
        parts.append(f"<span class='badge' title='label: {esc(t.labels)}'>{esc(t.labels)}</span>")
    if t.raw_status:
        parts.append(f"<span class='st st-{STATUS_CLASS[t.status]}' title='Status: {esc(t.raw_status)}'>{esc(t.raw_status)}</span>")
    if t.kind:
        parts.append(f"<span class='badge' title='Type: {esc(t.kind)}'>{esc(t.kind)}</span>")
    if t.blocked_by:
        v = "、".join(t.blocked_by)
        parts.append(f"<span class='badge' title='Blocked by: {esc(v)}'>{esc(v)}</span>")
    return f"<span class='tags'>{''.join(parts)}</span>" if parts else ""


def render(efforts: list[Effort], unparsed: list[Path], scratch: Path,
           sessions: list[Session] | None = None) -> str:
    sessions = sessions or []
    all_tasks = [t for e in efforts for t in e.tasks]
    c = {s: 0 for s in STATUS_LABEL}
    for t in all_tasks:
        c[t.status] += 1
    total = len(all_tasks)
    now = time.time()
    project = scratch.parent.name
    pct = round(c[DONE] * 100 / total) if total else 0

    band, ticks = stacked_bar(total, c, "") if total else ("", "")

    stale = [
        e
        for e in efforts
        if any(t.status != DONE for t in e.tasks)
        and (now - e.mtime) > STALE_DAYS * 86400
    ]
    recent = sorted(
        (t for t in all_tasks if t.status == DONE),
        key=lambda t: (not t.from_file, -t.mtime),
    )[:TIMELINE_LIMIT]
    open_now = sorted(
        (t for t in all_tasks if t.status == OPEN),
        key=lambda t: (-t.unlocks, t.effort, t.tid),
    )
    mem_files, res_files, rep_files = scan_index(scratch)
    # 会话状态文件:独立「会话」视图逐文件成组展示,不并入任何 feature 任务集
    sess_rows = [t for s in sessions for t in s.tasks]

    # 页内预览:把 md 原文嵌进页面——file:// 下 fetch 本地文件会被 CORS 拦,
    # 只能在生成期读。按相对路径去重,总字节封顶,超限的文件回退为新标签打开。
    pv_files: dict[str, str] = {}
    pv_budget = 2_000_000
    pv_titles: dict[str, str] = {}

    # 目录遍历缓存:每个 feature 目录只走一遍,md 预览 / 附件通道 / 文件树共用
    vis_cache: dict[str, list[Path]] = {}

    def vis_of(e: Effort) -> list[Path]:
        if e.name not in vis_cache:
            vis_cache[e.name] = list(iter_visible(e.path))
        return vis_cache[e.name]

    def add_pv(*paths) -> None:
        nonlocal pv_budget
        for p in paths:
            key = rel(str(p), scratch)
            if key in pv_files or pv_budget <= 0:
                continue
            st = file_stat(p)
            if st is None:
                continue
            try:
                if st.st_size > pv_budget:
                    # 超预算不整读:标题与正文预算解耦,md_title 只用前 2KB
                    with p.open("rb") as fh:
                        head = fh.read(2048)
                    pv_titles[key] = md_title(
                        head.decode("utf-8", errors="replace"), p.name)
                    continue
                text = p.read_text(encoding="utf-8", errors="replace")
            except FileNotFoundError:  # spec/map/decisions 等候选文件不存在是常态
                continue
            except OSError as e:
                log_error("render.preview_read", e, str(p))
                continue
            pv_titles[key] = md_title(text, p.name)
            pv_files[key] = text
            pv_budget -= len(text)

    add_pv(*mem_files, *res_files)
    add_pv(*(p for p in rep_files if p.suffix.lower() in (".md", ".txt")))
    for e in efforts:
        # decisions.md 只进已知文件集与预览通道,没有独立区块
        add_pv(e.path / "spec.md", e.path / "map.md", *e.research, e.path / "decisions.md")
        if e.name == ROOT:
            add_pv(*[s.path for s in sessions])  # 会话状态文件进预览通道
        add_pv(*(p for p in e.reports if p.suffix.lower() in (".md", ".txt")))
        # 票文件在目录树 md 之前嵌入:小文件优先吃 2MB 预算,大块头由下方
        # rich 轮按大小兜底
        add_pv(*[Path(s) for s in (t.source for t in e.tasks if t.from_file and t.source)])
        if e.single:
            add_pv(e.single)
        elif e.name != ROOT:
            # 目录树里的 md(design.md、notes.md 等附属文档)走 add_pv 的
            # 宽松解码(errors=replace);其余文本类由 rich 轮按大小公平分配
            add_pv(*(p for p in vis_of(e) if p.suffix.lower() == ".md"))
    add_pv(*unparsed)

    # 附件弹窗预览:html 原文进 tp-files(前端 iframe srcdoc 渲染),图片按
    # 扩展名 MIME 表转 base64 data URI 进 tp-imgs(前端 <img> 渲染),其余
    # 文件做文本嗅探(见 IMG_MIME 注释),文本原文进 tp-files。独立预算,按
    # 文件大小升序公平分配,不让第一个大文件独占预算饿死后面;超预算或
    # 二进制回退 ↗ 新标签。
    pv_imgs: dict[str, str] = {}
    rich: list[Path] = []
    for e in efforts:
        if e.name != ROOT and not e.single:
            rich.extend(vis_of(e))
    html_budget, img_budget = PV_HTML_BUDGET, PV_IMG_BUDGET
    seen_rich: set[str] = set()
    sized_rich = []
    for p in rich:
        try:
            sized_rich.append((p.stat().st_size, str(p), p))
        except OSError as e:
            log_error("render.preview_stat", e, str(p))
    for size, _, p in sorted(sized_rich):
        k = rel(str(p), scratch)
        if k in seen_rich or k in pv_files:
            continue
        seen_rich.add(k)
        precheck_preview(p)
        ext = p.suffix.lower()
        if ext in PV_MEDIA_EXTS:
            continue
        try:
            if ext == ".html":
                if html_budget <= 0 or size > html_budget:
                    continue
                text = p.read_text(encoding="utf-8", errors="replace")
                if len(text) > html_budget:
                    continue
                pv_files[k] = text
                html_budget -= len(text)
            elif ext in IMG_MIME:
                if img_budget <= 0 or size > img_budget:
                    continue
                data = p.read_bytes()
                if len(data) > img_budget:
                    continue
                pv_imgs[k] = (
                    f"data:{IMG_MIME[ext]};base64,"
                    + base64.b64encode(data).decode("ascii")
                )
                img_budget -= len(data)
            else:
                # 文本嗅探:前 8KB 无 NUL 且 utf-8 严格解码成功才算文本;
                # 失败 = 二进制,不进弹窗通道(回退 ↗ 新标签)
                if pv_budget <= 0 or size > pv_budget:
                    continue
                data = p.read_bytes()
                if len(data) > pv_budget or b"\0" in data[:8192]:
                    continue
                text = data.decode("utf-8")
                pv_files[k] = text
                pv_titles[k] = md_title(text, p.name)
                pv_budget -= len(text)
        except OSError as e:
            log_error("render.preview_read", e, str(p))
            continue
        except UnicodeDecodeError:  # 二进制,预期内
            continue

    # 搜索通道:全 .scratch 文本类全文嵌入,独立通道不吃任何预览预算。
    # 总量封顶 SEARCH_TEXT_BUDGET:超限停止收录并在搜索框附近提示「索引不完
    # 整」,防止大 .scratch 把页面撑爆。嗅探规则与弹窗预览一致:跳过视频/PDF/
    # 图片扩展,前 8KB 无 NUL 且 utf-8 严格解码成功才算文本;progress.html
    # 自身排除。遍历用 iter_search(os.walk),进入依赖垃圾目录前剪枝。
    pv_search: dict[str, str] = {}
    search_budget = SEARCH_TEXT_BUDGET
    search_truncated = False
    for p in iter_search(scratch):
        if p == scratch / "progress.html":
            continue
        ext = p.suffix.lower()
        if ext in PV_MEDIA_EXTS or ext in IMG_MIME:
            continue
        st = file_stat(p)
        if st is None:
            continue
        if st.st_size > search_budget:
            search_truncated = True
            break
        try:
            data = p.read_bytes()
            if b"\0" in data[:8192]:
                continue
            pv_search[rel(str(p), scratch)] = data.decode("utf-8")
            search_budget -= st.st_size
        except OSError as e:
            log_error("render.search_read", e, str(p))
            continue
        except UnicodeDecodeError:  # 二进制,预期内
            continue

    def human_size(p: Path) -> str:
        st = file_stat(p)
        if st is None:
            return ""
        n = st.st_size
        return f"{n / 1024:.1f}K" if n >= 1024 else f"{n}B"

    def day_mark(p: Path) -> str:
        """2026-10-22 → 10·22；不带日期前缀的文件用改动时间。"""
        m = re.match(r"(\d{4})-(\d{2})-(\d{2})", p.stem)
        if m:
            return f"{m.group(2)}·{m.group(3)}"
        st = file_stat(p)
        return time.strftime("%m·%d", time.localtime(st.st_mtime)) if st else ""

    tabs = [("<a class='on' href='#/overview'>概览</a>")]
    tabs.append(f"<a href='#/now'>可开工<span class='n'>{len(open_now)}</span></a>")
    tabs.append(f"<a href='#/specs'>功能台<span class='n'>{len(efforts)}</span></a>")
    if mem_files:
        tabs.append(f"<a href='#/memory'>决策档案<span class='n'>{len(mem_files)}</span></a>")
    if sessions:
        tabs.append(f"<a href='#/session'>会话<span class='n'>{len(sessions)}</span></a>")
    if res_files:
        tabs.append(
            f"<a href='#/research'>调研<span class='n'>{len(res_files)}</span></a>"
        )
    if rep_files:
        tabs.append(
            f"<a href='#/report'>报告<span class='n'>{len(rep_files)}</span></a>"
        )
    if stale:
        tabs.append(f"<a href='#/stale'>久未动<span class='n'>{len(stale)}</span></a>")
    if recent:
        tabs.append(f"<a href='#/recent'>最近完成<span class='n'>{len(recent)}</span></a>")
    nav_extra = "".join(tabs)

    icon_grid = "<svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.8'><rect x='3' y='3' width='7' height='9' rx='1.5'/><rect x='14' y='3' width='7' height='5' rx='1.5'/><rect x='14' y='12' width='7' height='9' rx='1.5'/><rect x='3' y='16' width='7' height='5' rx='1.5'/></svg>"
    icon_target = "<svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.8'><circle cx='12' cy='12' r='9'/><circle cx='12' cy='12' r='4'/></svg>"
    icon_board = "<svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.8'><path d='M8 6h13M8 12h13M8 18h13'/><circle cx='4' cy='6' r='1'/><circle cx='4' cy='12' r='1'/><circle cx='4' cy='18' r='1'/></svg>"
    icon_clock = "<svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.8'><path d='M12 8v4l2.5 2.5'/><circle cx='12' cy='12' r='9'/></svg>"
    icon_search = "<svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.8'><circle cx='11' cy='11' r='7'/><path d='m21 21-4.3-4.3'/></svg>"
    icon_alert = "<svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.8'><path d='M12 9v4M12 17h.01'/><circle cx='12' cy='12' r='9'/></svg>"

    side_proj = "".join(
        f"<a href='#/feature-{esc(e.name)}'><span class='nm'>{esc(e.name)}</span>"
        f"<span class='mini'><i style='width:{round(sum(1 for t in e.tasks if t.status == DONE) * 100 / len(e.tasks)) if e.tasks else 0}%'></i></span></a>"
        for e in efforts
    )

    chev = "<svg class='chev' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2.2'><path d='m6 9 6 6 6-6'/></svg>"

    def navgroup(cap: str, items: str) -> str:
        """一级分组头(可折叠) + 二级条目容器。"""
        if not items:
            return ""
        return (
            f"<button type='button' class='navcap' data-navcap>{cap}{chev}</button>"
            f"<div class='grp'>{items}</div>"
        )

    out = [
        "<!DOCTYPE html><html lang='zh-Hans'><head><meta charset='utf-8'>",
        "<meta name='viewport' content='width=device-width,initial-scale=1'>",
        f"<title>{esc(project)}·任务进度</title>",
        f"<style>{CSS}</style>",
        "<script>try{var t=localStorage.getItem('tp-theme');if(t)document.documentElement.dataset.theme=t}catch(e){}</script>",
        # 页面错误收集:file:// 页写不了日志,攒在数组里由右上角角标展示
        "<script>window.TP_ERRS=[];window.tpErr=function(w,m){TP_ERRS.push(w+': '+m);window.tpErrRender&&tpErrRender()};"
        "window.onerror=function(m,s,l){tpErr('onerror',m+' @'+(s||'')+':'+l)};"
        "addEventListener('unhandledrejection',function(e){tpErr('promise',String(e.reason))})</script>",
        "</head><body>",
        "<button class='theme-btn' type='button' id='themeToggle' aria-label='切换深浅色'>深色</button>",
        "<div class='app'>",
        "<aside class='side'>",
        f"<div class='workspace'><div class='mark'>sc</div><div class='ws'>{esc(project)}<span>.scratch 工作区</span></div></div>",
        "<nav class='nav'>",
        navgroup(
            "工作台",
            f"<a class='on' href='#/overview'>{icon_grid}总览<span class='cnt'>{total}</span></a>"
            f"<a href='#/now'>{icon_target}可开工<span class='cnt'>{len(open_now)}</span></a>",
        ),
        navgroup(
            "功能台",
            f"<a href='#/specs'>{icon_board}全部功能<span class='cnt'>{len(efforts)}</span></a>"
            + (f"<div class='proj'>{side_proj}</div>" if efforts else ""),
        ),
        navgroup(
            "档案库",
            "".join(
                [
                    f"<a href='#/memory'>{icon_clock}决策档案<span class='cnt'>{len(mem_files)}</span></a>"
                    if mem_files
                    else "",
                    f"<a href='#/research'>{icon_search}调研<span class='cnt'>{len(res_files)}</span></a>"
                    if res_files
                    else "",
                    f"<a href='#/report'>{icon_search}报告<span class='cnt'>{len(rep_files)}</span></a>"
                    if rep_files
                    else "",
                    f"<a href='#/session'>{icon_clock}会话<span class='cnt'>{len(sessions)}</span></a>"
                    if sessions
                    else "",
                ]
            ),
        ),
        "<div class='navcap' style='cursor:default'>即将上线</div>",
        "<div class='soon'>更多模块<span class='soon-tag'>规划中</span></div>",
        "</nav>",
        f"<div class='foot'><div class='ava'>{esc(project[:1].upper())}</div><div class='who'>{esc(project)}<span>本地模式 · file:// 直开</span></div></div>",
        "</aside>",
        "<div class='right'>",
        "<header class='top'>",
        "<span class='crumb'><b>.scratch</b> / 总览</span>",
        "<label class='search'>",
        "<svg width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2'><circle cx='11' cy='11' r='7'/><path d='m21 21-4.3-4.3'/></svg>",
        "<input id='tpFilter' type='text' placeholder='过滤票号、标题、feature…' aria-label='过滤行'>",
        "<kbd>输入即滤</kbd>",
        "</label>",
        "<button class='gsearch' type='button' id='tpSearchBtn' aria-label='全局搜索'>",
        "<svg width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2'><circle cx='11' cy='11' r='7'/><path d='m21 21-4.3-4.3'/></svg>",
        "搜索文件、内容…<kbd>⌘K</kbd></button>",
        "<button class='errbadge' type='button' id='tpErrBadge' hidden></button>",
        "<div class='errpanel' id='tpErrPanel' hidden><pre id='tpErrList'></pre>"
        "<button class='btn' type='button' id='tpErrCopy'>复制全部</button></div>",
        "</header>",
        "<div class='pagebar'>",
        "<div class='row'>",
        f"<h1>任务进度 <span class='scope'>{total} 票 · {pct}%</span></h1>",
        f"<div class='acts'><a class='btn' href='#/now'>可开工 {len(open_now)}</a></div>" if total else "",
        "</div>",
        f"<nav class='tabs'>{nav_extra}</nav>",
        "</div>",
        "<div class='pagebody'>",
        "<div class='mmd-viewer' id='mmdViewer'><button class='close' type='button' id='mmdClose'>关闭</button>"
        "<div class='stage' id='mmdStage'></div>"
        "<p class='hint'>滚轮缩放 · 拖拽平移 · 双击复位 · ESC 退出</p></div>",
        f"<div class='focus rise d1'><span class='pulse'></span><div class='ft'>{headline(efforts)}</div>"
        f"<a class='btn' href='#/now'>看可开工的票</a></div>" if total else "",
        "<section class='view on' id='overview' data-route='overview' style='border-top:0;padding-top:0'>",
        "<div class='kpis rise d2'>",
        f"<div class='kpi'><div class='k'><i style='background:var(--done-fill)'></i>已完成</div>"
        f"<div class='v'><span data-n='{c[DONE]}'>0</span><small>/ {total} 票</small></div>"
        f"<div class='meter'><i style='--w:{pct}%;background:var(--done-fill)'></i></div></div>",
        f"<div class='kpi'><div class='k'><i style='background:var(--active-fill)'></i>进行中</div>"
        f"<div class='v'><span data-n='{c[ACTIVE]}'>0</span></div>"
        f"<div class='meter'><i style='--w:{round(c[ACTIVE] * 100 / total) if total else 0}%;background:var(--active-fill)'></i></div></div>",
        f"<div class='kpi'><div class='k'><i style='background:var(--open-fill)'></i>可开工</div>"
        f"<div class='v'><span data-n='{c[OPEN]}'>0</span></div>"
        f"<div class='meter'><i style='--w:{round(c[OPEN] * 100 / total) if total else 0}%;background:var(--open-fill)'></i></div></div>",
        f"<div class='kpi'><div class='k'><i style='background:var(--blocked-fill)'></i>被阻塞</div>"
        f"<div class='v'><span data-n='{c[BLOCKED]}'>0</span></div>"
        f"<div class='meter'><i style='--w:{round(c[BLOCKED] * 100 / total) if total else 0}%;background:var(--blocked-fill)'></i></div></div>",
        "</div>",
        f"<p class='statline rise d3'>feature <span>{len(efforts)}</span> 个 · 票 <span>{total}</span> 张 · "
        f"总进度 <span>{pct}%</span>（{c[DONE]} ÷ {total}） · 生成于 {time.strftime('%Y-%m-%d %H:%M')} · "
        f"扫描 <code>{esc(str(scratch))}</code> 下 {len(efforts)} 个 feature 目录的票面文件，"
        f"另有 <code>.scratch/session/*.md</code> 会话状态文件 {len(sessions)} 个（独立展示，不计入进度）。一次快照，无历史记录——本页所有数字都由这一次扫描直接数出来。</p>",
        f"<div class='stack rise d3'>{band}</div><div class='ticks rise d3'>{ticks}</div>",
        "<p class='note rise d4'>",
        "<b>进度 = 已完成 ÷ 总票数</b>，被阻塞的票也算在分母里——所以这个百分比是"
        "「全部要做的事完成了多少」，不是「手头能推进的事完成了多少」。<br>",
        "<b>四种状态是一条单向的路</b>：被阻塞 → 可开工 → 进行中 → 已完成，票只前进不后退。<br>",
        "<b>未建票</b> = 只在 map.md / 清单上有一行、还没有票面文件的条目；「票已建齐」= 每一条都有对应票面文件。<br>",
        "<b>一张票 = 一个票面文件</b>；<code>session/*.md</code> 是各会话自己的状态文件，"
        "在「会话」页独立展示，不计入这里的进度。所以「已完成」里可能包含「写 spec.md」这类过程记录，不等于功能数。",
        "</p></section>",
    ]

    # 功能台首页:每个 feature 一行,点名字进该 feature 的独立视图
    out += [
        "<section class='view' id='specs' data-route='specs'>",
        "<h2>功能台</h2>",
        "<p class='sub'>每个 feature 一行：票数按状态拆开，进度 = 该 feature 的已完成 ÷ 该 feature 总票数。"
        "「可开工」列非零说明这个 feature 现在就有活能干；点 feature 名进它的独立页面。</p>",
        "<table><thead><tr><th style='width:150px'>feature</th><th style='width:150px'>分布</th>"
        "<th class='num'>可开工</th><th class='num'>进行中</th><th class='num'>已完成</th>"
        "<th class='num'>被阻塞</th><th class='num'>ticket</th><th class='num'>未建</th>"
        "<th class='num'>进度</th></tr></thead><tbody>",
    ]
    spec_rows = sorted(
        efforts,
        key=lambda e: (
            -sum(1 for t in e.tasks if t.status == OPEN),
            e.name,
        ),
    )
    for effort in spec_rows:
        ec = {s: 0 for s in STATUS_LABEL}
        for t in effort.tasks:
            ec[t.status] += 1
        tbd = sum(1 for t in effort.tasks if not t.from_file)
        et = len(effort.tasks)
        epct = round(ec[DONE] * 100 / et) if et else 0
        band_e, _ = stacked_bar(et, ec, "") if et else ("", "")
        out.append(
            f"<tr><td class='spec'><a href='#/feature-{esc(effort.name)}'>{esc(effort.name)}</a>{copy_btn(effort.name)}</td>"
            f"<td><div class='minibar' style='height:8px;border:1px solid var(--rule);border-radius:4px'>{band_e}</div></td>"
            f"<td class='num'>{ec[OPEN] or '·'}</td>"
            f"<td class='num'>{ec[ACTIVE] or '·'}</td>"
            f"<td class='num'>{ec[DONE] or '·'}</td>"
            f"<td class='num'>{ec[BLOCKED] or '·'}</td>"
            f"<td class='num'>{et}</td>"
            f"<td class='num'>{tbd or '·'}</td>"
            f"<td class='num'>{epct}%</td></tr>"
        )
    out.append("</tbody></table></section>")

    out += [
        "<section class='view' id='now' data-route='now'>",
        f"<h2>可开工的票 · {len(open_now)} 张</h2>",
        "<p class='sub'>未完成、没有前置票挡着、也没人在做的票。按「直接解锁」从多到少排——"
        "解锁得多的票，做完能让更多票动起来。</p>",
    ]
    if open_now:
        out += [
            "<table><thead><tr><th style='width:130px'>feature</th><th style='width:44px'>ticket</th>"
            "<th>标题</th><th style='width:70px'>类型</th><th class='num'>解锁</th></tr></thead>",
        ]
        out += [
            "<tbody>"
            + "".join(
                f"<tr><td class='spec'><a href='#/feature-{esc(t.effort)}'>{esc(t.effort)}</a>{copy_btn(t.effort)}</td>"
                f"<td class='lbl'>{esc(t.label)}{copy_btn(f'{t.effort}#{t.tid}', '票号') if t.tid else ''}</td>"
                f"<td class='t'>{task_link(t, scratch, pv_files)}</td>"
                f"<td class='meta'>{esc(t.kind) or '—'}</td>"
                f"<td class='num {'unlocks' if t.unlocks else 'unlocks-0'}'>"
                f"{t.unlocks or '·'}</td></tr>"
                for t in open_now
            )
            + "</tbody></table>",
        ]
    else:
        out.append("<p class='empty'>没有可直接开工的票——要么全做完了，要么都卡在别的票后面。</p>")
    out.append("</section>")

    # 每个 feature 一个独立视图(hash 路由 feature-<名>),代替原来的「按 spec 明细」长列表
    for effort in efforts:
        out.append(f"<div class='view' id='view-feature-{esc(effort.name)}' data-route='feature-{esc(effort.name)}'>")
        ec = {s: 0 for s in STATUS_LABEL}
        for t in effort.tasks:
            ec[t.status] += 1
        et = len(effort.tasks)
        epct = round(ec[DONE] * 100 / et) if et else 0
        minibar, _ = stacked_bar(et, ec, "") if et else ("", "")
        name_html = esc(effort.name)
        # 徽章纯标签不可点:展示入口统一收进文档区块(弹窗)与底部附件区块
        kinds = []
        if effort.is_map:
            kinds.append("<span class='kind'>wayfinder 地图</span>")
        if effort.has_spec:
            kinds.append("<span class='kind'>spec</span>")
        if effort.single:
            kinds.append("<span class='kind tbd'>单文件</span>")
        # 文档入口:地图 / 单文件各一个区块。链接带
        # target=_blank,点击被拦截器接住进居中弹窗;超预算文件不在
        # tp-files,回退真新标签,加 ↗ 区分。spec/memory 清单已并入
        # tickets 卡头与 memory 任务表,不再单设区块
        def fbox(label: str, cnt: int, body: str) -> str:
            return (f"<section class='filebox'><h4>{label} "
                    f"<span class='badge'>{cnt}</span></h4>"
                    f"<div class='fbox-list'>{body}</div></section>")

        def chip(k: str, t: str) -> str:
            return (f"<a class='chipf' href='{esc(k)}' target='_blank' rel='noopener'>"
                    f"{esc(t)}{' ↗' if k not in pv_files else ''}</a>")

        doc_sections = []
        if effort.is_map:
            k = rel(str(effort.path / "map.md"), scratch)
            doc_sections.append(fbox("map", 1, chip(k, pv_titles.get(k, "map.md"))))
        if effort.single:
            k = rel(str(effort.single), scratch)
            doc_sections.append(fbox("docs", 1, chip(k, pv_titles.get(k, effort.single.name))))
        # 未建票 = 只有 map.md/清单行、还没有票面文件的条目
        tbd = sum(1 for t in effort.tasks if not t.from_file)
        if et and tbd:
            kinds.append(f"<span class='kind tbd'>未建票 {tbd}</span>")
        elif et:
            kinds.append("<span class='kind ok'>票已建齐</span>")
        out += [
            "<div class='spec-head'>",
            f"<h3>{name_html}{copy_btn(effort.name)}"
            f"<span class='share-wrap'><button type='button' class='share-btn'>分享</button>"
            f"<span class='share-menu'>"
            f"<button type='button' data-share='progress' data-spec='{esc(effort.name)}'>进度(文字)</button>"
            f"<button type='button' data-share='deps-img' data-spec='{esc(effort.name)}'>依赖图(图片)</button>"
            f"<button type='button' data-share='deps-md' data-spec='{esc(effort.name)}'>依赖(源码)</button>"
            f"</span></span></h3>",
            *kinds,
            f"<span class='cnt'>{et} 张 · {ec[DONE]} 已完成</span></div>",
            *doc_sections,
            f"<div class='minibar'>{minibar}</div>",
            f"<div class='minicap'><span>{STATUS_LABEL[DONE]} {ec[DONE]}</span>"
            f"{('<span>未建票 %d</span>' % tbd) if tbd else ''}"
            f"<span>{epct}%({ec[DONE]} ÷ {et})</span></div>" if et else "",
        ]
        # 分区按来源归类:票面文件(from_file)进 tickets 表;非票面勾选行按
        # 来源文件分——map.md 行走 roadmap 路线列表,其余是 feature 内清单
        # 勾选行,进 memory 表。会话文件(session/)不进 feature 任务集。
        file_tasks = [t for t in effort.tasks if t.from_file]
        map_rows = [t for t in effort.tasks
                    if not t.from_file and Path(t.source).name == "map.md"]
        mem_rows = [t for t in effort.tasks
                    if not t.from_file and Path(t.source).name != "map.md"]
        mmd = mermaid_graph(effort)
        # tickets 区最前:表格(含 frontmatter 徽章)+ 依赖图;spec 入口并进卡头
        if file_tasks or mmd or effort.has_spec:
            spec_chip = (chip(rel(str(effort.path / "spec.md"), scratch), "spec")
                         if effort.has_spec else "")
            out.append(f"<section class='filebox'>"
                       f"<h4>tickets <span class='badge'>{len(file_tasks)}</span>{spec_chip}</h4>")
            if file_tasks:
                out += [
                    f"<table><thead><tr><th style='width:44px'>ticket</th>"
                    f"<th>标题<span class='share-wrap'><button type='button' class='share-btn'>分享</button>"
                    f"<span class='share-menu'>"
                    f"<button type='button' data-share='table-md' data-spec='{esc(effort.name)}'>表格(文字)</button>"
                    f"<button type='button' data-share='table-img' data-spec='{esc(effort.name)}'>表格(图片)</button>"
                    f"</span></span></th>"
                    f"<th style='width:64px'>状态</th><th style='width:110px'>阻塞于</th>"
                    "<th class='num'>解锁</th></tr></thead><tbody>",
                ]
                for t in file_tasks:
                    meta = []
                    if t.dangling:
                        meta.append(
                            "<s class='dangling'>"
                            + " ".join(esc(d) for d in t.dangling)
                            + "</s>"
                        )
                    if t.deps:
                        meta.append(" ".join(f"<a href='#'>{esc(d)}</a>" for d in t.deps))
                    blocked_cell = (
                        "、".join(meta) if meta else "—"
                    )
                    out.append(
                        f"<tr class='r-{STATUS_CLASS[t.status]}'>"
                        f"<td class='lbl'>{esc(t.label)}{copy_btn(f'{t.effort}#{t.tid}', '票号') if t.tid else ''}</td>"
                        + f"<td class='t'>{task_link(t, scratch, pv_files)}{ticket_tags(t)}</td>"
                        f"<td><span class='st st-{STATUS_CLASS[t.status]}'>"
                        f"{STATUS_LABEL[t.status]}</span></td>"
                        f"<td class='meta'>{blocked_cell}</td>"
                        f"<td class='num {'unlocks' if t.unlocks else 'unlocks-0'}'>"
                        f"{t.unlocks or '·'}</td></tr>"
                    )
                out.append("</tbody></table>")
            if mmd:
                out.append(f"<pre class='mmd' data-spec='{esc(effort.name)}'>{esc(mmd)}</pre>")
            out.append("</section>")
        if not et:
            out.append("<p class='empty'>只有 spec / 地图，没扫到票。</p>")
        out += design_gallery(effort, scratch)
        if map_rows:
            out += [
                f"<section class='filebox'><h4>roadmap <span class='badge'>{len(map_rows)}</span></h4>",
                "<table><thead><tr><th>路线</th>"
                "<th style='width:64px'>状态</th>"
                "<th class='num'>解锁</th></tr></thead><tbody>",
            ]
            for t in map_rows:
                tid = f"<code class='lbl'>{esc(t.label)}</code> " if t.tid else ""
                out.append(
                    f"<tr class='r-{STATUS_CLASS[t.status]}'>"
                    f"<td class='t'>{tid}{task_link(t, scratch, pv_files)}</td>"
                    f"<td><span class='st st-{STATUS_CLASS[t.status]}'>"
                    f"{STATUS_LABEL[t.status]}</span></td>"
                    f"<td class='num {'unlocks' if t.unlocks else 'unlocks-0'}'>"
                    f"{t.unlocks or '·'}</td></tr>"
                )
            out.append("</tbody></table></section>")
        if effort.research:
            links = "".join(
                f"<a class='chipf' href='{esc(rel(str(p), scratch))}' target='_blank' rel='noopener'>"
                f"{esc(re.sub(r'^\d+-', '', p.stem).replace('-', ' '))}</a>"
                for p in effort.research
            )
            out.append(fbox("research", len(effort.research), links))
        # reports/:一次性报告独立区块,同 research 定位(清单+链接+预览)
        if effort.reports:
            links = "".join(
                f"<a class='chipf' href='{esc(rel(str(p), scratch))}' target='_blank' rel='noopener'>"
                f"{esc(p.stem if p.suffix.lower() == '.md' else p.name)}</a>"
                for p in effort.reports
            )
            out.append(fbox("reports", len(effort.reports), links))
        if mem_rows and effort.name != ROOT:
            # 根级 session 勾选行改渲染进独立任务状态视图,不出现在 (根目录) 卡
            srcs = sorted({Path(t.source).name for t in mem_rows if t.source})
            days = int((now - max(t.mtime for t in mem_rows)) / 86400)
            out += [
                f"<section class='filebox'><h4>memory <span class='badge'>{len(mem_rows)}</span>"
                f"<span class='cnt'>{'、'.join(srcs)} · {days} 天前更新</span></h4>",
                "<table><thead><tr><th>任务</th>"
                "<th style='width:64px'>勾选</th></tr></thead><tbody>",
            ]
            for t in mem_rows:
                tid = f"<code class='lbl'>{esc(t.label)}</code> " if t.tid else ""
                out.append(
                    f"<tr class='r-{STATUS_CLASS[t.status]}'>"
                    f"<td class='t'>{tid}{task_link(t, scratch, pv_files)}"
                    f"{copy_btn(t.title, '任务')}</td>"
                    f"<td><span class='st st-{STATUS_CLASS[t.status]}'>"
                    f"{STATUS_LABEL[t.status]}</span></td></tr>"
                )
            out.append("</tbody></table></section>")
        # 文件浏览器:沉到视图底部,不做桶归类——feature 目录里每个文件都在
        # 树里(隐藏目录与系统垃圾除外)。目录条目可展开(details/summary,
        # 递归文件数),文件是叶子,条目规则与 chip 一致(文本/图片弹窗,二进制 ↗)
        if effort.n_files:
            files = vis_of(effort)
            tree: dict = {}
            for f in files:
                node = tree
                for part in f.relative_to(effort.path).parts[:-1]:
                    node = node.setdefault(part, {})
                node[f.name] = f

            def chipf(p: Path) -> str:
                k = rel(str(p), scratch)
                in_pv = k in pv_files or k in pv_imgs or p.suffix.lower() in PV_MEDIA_EXTS
                mark = "" if in_pv else " ↗"
                return (f"<a class='chipf' href='{esc(k)}' target='_blank' rel='noopener'>"
                        f"{esc(display_title(p))}{mark}</a>")

            def count(node: dict) -> int:
                return sum(count(v) if isinstance(v, dict) else 1
                           for v in node.values())

            def emit(node: dict) -> str:
                return "".join(
                    f"<details class='fdir' open><summary>{esc(name)}/ · {count(sub)} 文件</summary>"
                    f"<div class='fdir-list'>{emit(sub)}</div></details>"
                    if isinstance(sub, dict)
                    else chipf(sub)
                    for name, sub in node.items()
                )

            n = len(files)
            out += [
                "<section class='filebox'>",
                f"<h4>文件 <span class='badge'>{n}</span></h4>",
                f"<details class='fdir' open><summary>.scratch/{esc(effort.name)}/ · {n} 文件</summary>"
                f"<div class='fdir-list'>{emit(tree)}</div></details>",
                "</section>",
            ]
        out.append("</div>")

    if stale:
        rows = sorted(stale, key=lambda e: e.mtime)
        out += ["<section class='view' id='stale' data-route='stale'>", "<h2>久未动</h2>",
                f"<p class='sub'>超过 {STALE_DAYS} 天没有任何文件改动、且还有未完成票的 feature。</p>"]
        out += [
            "<table><thead><tr><th>feature</th><th class='num'>未完成</th>"
            "<th class='num'>最后改动</th></tr></thead><tbody>",
            "".join(
                f"<tr><td class='spec'><a href='#/feature-{esc(e.name)}'>{esc(e.name)}</a>{copy_btn(e.name)}</td>"
                f"<td class='num'>{sum(1 for t in e.tasks if t.status != DONE)} 张</td>"
                f"<td class='num'>{int((now - e.mtime) / 86400)} 天前</td></tr>"
                for e in rows
            ),
            "</tbody></table>",
            "</section>",
        ]

    if recent:
        out += [
            "<section class='view' id='recent' data-route='recent'>",
            f"<h2>最近完成 · {len(recent)} 条</h2>",
            "<p class='sub'>按源文件修改时间倒序，最多 "
            f"{TIMELINE_LIMIT} 条。票面文件排在勾选行前面——勾选行共用同一个文件时间，"
            "彼此之间没有先后。</p>",
            "<table><thead><tr><th style='width:110px'>日期</th><th style='width:130px'>feature</th>"
            "<th>标题</th></tr></thead><tbody>",
            "".join(
                f"<tr class='r-done'><td class='lbl'>"
                f"{time.strftime('%Y-%m-%d', time.localtime(t.mtime))}</td>"
                f"<td class='spec'><a href='#/feature-{esc(t.effort)}'>{esc(t.effort)}</a>{copy_btn(t.effort)}</td>"
                f"<td class='t'>{task_link(t, scratch, pv_files)}</td></tr>"
                for t in recent
            ),
            "</tbody></table>",
            "</section>",
        ]

    if mem_files:
        # 变更审计流:统计条 + 日存根。决策内容不写进 HTML——点开当天才从
        # tp-files 嵌入的原文实时解析渲染,收起即释放,页面体积与内存有界。
        tot_dec = tot_me = tot_ov = 0
        stubs = []
        for p in mem_files:
            try:
                text = p.read_text(encoding="utf-8", errors="replace")
            except OSError as e:
                log_error("render.memory_read", e, str(p))
                text = ""
            dec, raw = ledger_counts(text)
            tot_dec += dec
            tot_me += text.count("| 我说: ")
            tot_ov += text.count("推翻")
            zero = " · 全原文" if dec == 0 else ""
            stubs.append(
                f"<div class='mstub' data-mem='{esc(rel(str(p), scratch))}'>"
                f"<button type='button' class='mhead'><span class='d'>{day_mark(p)}</span>"
                f"<span class='cnt'>{dec} 条规整 · {raw} 行原文{zero}</span>"
                f"<a href='{esc(rel(str(p), scratch))}' target='_blank' rel='noopener'>原文</a>"
                "<svg class='chev' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2.4'><path d='m6 9 6 6 6-6'/></svg></button>"
                "<div class='mbody'></div></div>"
            )
        out += [
            "<section class='view' id='memory' data-route='memory'>",
            "<h2>决策档案 <span class='badge'>memory/</span></h2>",
            "<p class='sub'>按天追加的决策账本。规整决策行渲染成变更卡,不符合格式的原文原样保留、一行不丢;内容点开当天才实时解析,不写死进本页。</p>",
            "<div class='mstats'>"
            f"<div class='mstat'><b>{tot_dec}</b><span>规整决策</span></div>"
            f"<div class='mstat blue'><b>{tot_me}</b><span>含「我说」</span></div>"
            f"<div class='mstat red'><b>{tot_ov}</b><span>提到推翻</span></div>"
            f"<div class='mstat'><b>{len(mem_files)}</b><span>天</span></div></div>",
            "".join(stubs),
            "</section>",
        ]
    if res_files:
        out += [
            "<section class='view' id='research' data-route='research'>",
            "<h2>调研 <span class='badge'>research/</span></h2>",
            "<p class='sub'>顶层 research/ 的调研报告，只读参考，不参与进度统计。</p>",
            "<div class='panel'>",
            "<table><thead><tr><th style='width:80px'>日期</th><th>文件</th>"
            "<th class='num' style='width:90px'>大小</th></tr></thead><tbody>",
            "".join(
                f"<tr><td class='lbl'>{day_mark(p)}</td>"
                f"<td class='t'><a href='{esc(rel(str(p), scratch))}' target='_blank' rel='noopener'>"
                f"{esc(p.name)}</a></td>"
                f"<td class='num'>{human_size(p)}</td></tr>"
                for p in res_files
            ),
            "</tbody></table></div>",
            "</section>",
        ]
    if rep_files:
        # 根级 report/(单数):收尾迁移的一次性报告,按 <feature>/ 子目录归档,独立视图
        # 视图内按一级子目录分块,块标题=子目录名;report/ 根下散件归「(根目录)」组
        root_rep = [p for p in rep_files if len(p.relative_to(scratch / "report").parts) == 1]
        rep_groups: dict[str, list[Path]] = {}
        for p in rep_files:
            parts = p.relative_to(scratch / "report").parts
            if len(parts) > 1:
                rep_groups.setdefault(parts[0], []).append(p)

        def rep_table(files: list[Path]) -> str:
            return (
                "<div class='panel'>"
                "<table><thead><tr><th style='width:80px'>日期</th><th>文件</th>"
                "<th class='num' style='width:90px'>大小</th></tr></thead><tbody>"
                + "".join(
                    f"<tr><td class='lbl'>{day_mark(p)}</td>"
                    f"<td class='t'><a href='{esc(rel(str(p), scratch))}' target='_blank' rel='noopener'>"
                    f"{esc(p.relative_to(scratch / 'report').name)}</a></td>"
                    f"<td class='num'>{human_size(p)}</td></tr>"
                    for p in files
                )
                + "</tbody></table></div>"
            )

        out += [
            "<section class='view' id='report' data-route='report'>",
            "<h2>公共报告 <span class='badge'>report/</span></h2>",
            "<p class='sub'>收尾时迁到 .scratch/report/ 的一次性报告，按 feature 子目录归档保留，只读参考。</p>",
        ]
        if root_rep:
            out += [
                f"<h4>(根目录) <span class='badge'>{len(root_rep)}</span></h4>",
                rep_table(root_rep),
            ]
        for g in sorted(rep_groups):
            out += [
                f"<h4>{esc(g)} <span class='badge'>{len(rep_groups[g])}</span></h4>",
                rep_table(rep_groups[g]),
            ]
        out.append("</section>")

    if sessions:
        # 会话状态文件:每个 .scratch/session/<id>.md 一张独立卡,不并入 feature
        out += [
            "<section class='view' id='session' data-route='session'>",
            "<h2>会话 <span class='badge'>session/</span></h2>",
            "<p class='sub'>.scratch/session/ 下每个会话状态文件一组：各自的目标验收行与勾选状态，"
            "只读参考，不计入全局进度。</p>",
        ]
        for s in sessions:
            done_n = sum(1 for t in s.tasks if t.status == DONE)
            k = rel(str(s.path), scratch)
            mark = "" if k in pv_files else " ↗"
            days = int((now - s.mtime) / 86400)
            when = "今天" if days <= 0 else f"{days} 天前"
            out += [
                "<section class='filebox'><h4>"
                f"<a class='chipf' href='{esc(k)}' target='_blank' rel='noopener'>"
                f"{esc(s.title or s.path.stem)}{mark}</a> "
                f"<span class='badge'>已完成 {done_n} / {len(s.tasks)}</span>"
                f"<span class='cnt'>{when}更新</span></h4>",
                "<table><thead><tr><th>任务</th>"
                "<th style='width:64px'>勾选</th></tr></thead><tbody>",
                "".join(
                    f"<tr class='r-{STATUS_CLASS[t.status]}'>"
                    f"<td class='t'>{task_link(t, scratch, pv_files)}"
                    f"{copy_btn(t.title, '任务')}</td>"
                    f"<td><span class='st st-{STATUS_CLASS[t.status]}'>"
                    f"{STATUS_LABEL[t.status]}</span></td></tr>"
                    for t in s.tasks
                ),
                "</tbody></table></section>",
            ]
        out.append("</section>")

    out += [
        "<footer>口径：进度 = 已完成 ÷ 总票数，被阻塞计入分母 · 一次快照，无历史统计 · "
        f"{esc('tracking_progress.py')} 生成，file:// 直开</footer>",
        "</div></div></div>",
    ]

    import json as _json
    share = {
        e.name: {
            "is_map": e.is_map,
            "tasks": [
                {"tid": t.tid, "title": t.title, "st": STATUS_CLASS[t.status],
                 "deps": t.deps, "f": 0 if t.from_file else 1}
                for t in e.tasks
            ],
            "mmd": mermaid_graph(e),
        }
        for e in efforts
    }
    out.append(
        "<script id='tp-data' type='application/json'>"
        + _json.dumps(share, ensure_ascii=False).replace("<", "\\u003c")
        + "</script>"
    )
    out.append(
        "<script id='tp-files' type='application/json'>"
        + _json.dumps(pv_files, ensure_ascii=False).replace("<", "\\u003c")
        + "</script>"
    )
    # 生成期提取的 md h1 展示标题,openPv 只做 TITLES[k]||k 回退
    out.append(
        "<script id='tp-titles' type='application/json'>"
        + _json.dumps(pv_titles, ensure_ascii=False).replace("<", "\\u003c")
        + "</script>"
    )
    # 图片 base64 data URI 通道:openPv 命中即 <img> 直显
    out.append(
        "<script id='tp-imgs' type='application/json'>"
        + _json.dumps(pv_imgs, ensure_ascii=False).replace("<", "\\u003c")
        + "</script>"
    )
    # 搜索通道:路径→全文,前端 tpSearch 现算
    out.append(
        "<script id='tp-search' type='application/json'>"
        + _json.dumps(pv_search, ensure_ascii=False).replace("<", "\\u003c")
        + "</script>"
    )

    out += [
        "<script>document.querySelectorAll('[data-copy-spec]').forEach(button => button.addEventListener('click', async () => {"
        "if (button.classList.contains('copied')) return;"
        "var ta; try { await navigator.clipboard.writeText(button.dataset.copySpec); } "
        "catch { ta = document.createElement('textarea'); ta.value = button.dataset.copySpec;"
        " ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta);"
        " ta.select(); document.execCommand('copy'); ta.remove(); }"
        " button.classList.add('copied'); button.textContent = '已复制'; "
        "setTimeout(function(){ button.classList.remove('copied'); button.innerHTML = button.dataset.icon; }, 1600);"
        "}));"
        "document.querySelectorAll('[data-copy-spec]').forEach(button => button.dataset.icon = button.innerHTML);</script>",
        # 分享:spec 头 / ticket 表 / mermaid 图,点击即复制进剪贴板,toast 通知成败
        "<div class='pv-wrap' id='pvWrap'><div class='pv-card'>"
        "<div class='pv-head'><span class='t' id='pvTitle'></span>"
        "<a class='raw' id='pvRaw' target='_blank' rel='noopener'>新标签打开</a>"
        "<button class='close' type='button' id='pvClose'>关闭</button></div>"
        "<div class='pv-body' id='pvBody'></div></div></div>",
        "<div class='toast' id='tpToast'></div>",
        # 全局搜索覆盖层:⌘K 或页首按钮唤出,Esc/点外部关闭
        "<div class='s-wrap' id='sWrap'><div class='s-card'>",
        "<div class='s-bar'>",
        "<svg width='15' height='15' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2'><circle cx='11' cy='11' r='7'/><path d='m21 21-4.3-4.3'/></svg>",
        "<input id='sInput' type='text' placeholder='搜索文件夹名、文件名、全文内容…' aria-label='全局搜索'>",
        "<label class='s-re'><input type='checkbox' id='sRe'>.*</label>",
        "<kbd>esc</kbd>",
        "</div>",
        *( ["<div class='s-hint'>索引不完整:全文索引达上限,部分文件未收录</div>"]
           if search_truncated else [] ),
        "<div class='s-results' id='sResults'><div class='s-hint'>输入即搜:文件夹名 / 文件名 / 内容三维度,勾选 .* 切正则</div></div>",
        "</div></div>",
        # 搜索核心:纯函数 window.tpSearch(data,q,useRe,cap),node 可独立跑
        r"<script id='tp-search-core'>window.tpSearch=function(data,q,useRe,cap){"
        r"cap=cap||3;"
        r"var files=Object.keys(data).map(function(k){"
        r"var parts=k.split('/');"
        r"return{k:k,name:parts[parts.length-1],dirs:parts.slice(0,-1),lines:data[k].split('\n')}});"
        r"var test;"
        r"if(useRe){try{var r=new RegExp(q,'i');test=function(s){return r.test(s)}}catch(e){return{err:String(e&&e.message||e),hits:[]}}}"
        r"else{var ql=q.toLowerCase();test=function(s){return s.toLowerCase().indexOf(ql)>=0}}"
        r"var hits=[];"
        r"files.forEach(function(f){"
        r"var folder=false;for(var i=0;i<f.dirs.length;i++)if(test(f.dirs[i])){folder=true;break}"
        r"var file=test(f.name);"
        r"var lines=[];for(var j=0;j<f.lines.length;j++)if(test(f.lines[j]))lines.push(j);"
        r"if(folder)hits.push({k:f.k,dim:'folder'});"
        r"if(file)hits.push({k:f.k,dim:'file'});"
        r"if(lines.length)hits.push({k:f.k,dim:'content',lines:lines.slice(0,cap),more:lines.length>cap?lines.length-cap:0});"
        r"});"
        r"var rank={folder:0,file:1,content:2};"
        r"hits.sort(function(a,b){return rank[a.dim]!==rank[b.dim]?rank[a.dim]-rank[b.dim]:(a.k<b.k?-1:a.k>b.k?1:0)});"
        r"return{err:'',hits:hits.slice(0,100)}};</script>",
        # 搜索 UI:200ms 防抖,内容命中跳预览定位/未嵌通道就地展开,维度徽章混排
        r"<script>(function(){"
        r"var SEARCH={};try{SEARCH=JSON.parse(document.getElementById('tp-search').textContent)}catch(e){tpErr('json:tp-search',e.message)}"
        r"function escHtml(s){return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\"/g,'&quot;')}"
        r"var wrap=document.getElementById('sWrap'),input=document.getElementById('sInput'),"
        r"re=document.getElementById('sRe'),box=document.getElementById('sResults'),"
        r"btn=document.getElementById('tpSearchBtn');"
        r"function open(){wrap.classList.add('open');input.focus();input.select();run()}"
        r"function close(){wrap.classList.remove('open')}window._closeSearch=close;"
        r"btn.addEventListener('click',open);"
        r"wrap.addEventListener('click',function(e){if(e.target===wrap)close()});"
        r"document.addEventListener('keydown',function(e){"
        r"if(e.key==='Escape')close();"
        r"if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){e.preventDefault();open()}});"
        r"var tm;"
        r"function run(){"
        r"var q=input.value.trim(),res=window.tpSearch(SEARCH,q,re.checked);"
        r"if(res.err){box.innerHTML='<div class=\'s-hint\'>正则无效:'+escHtml(res.err)+'</div>';return}"
        r"if(!q){box.innerHTML='<div class=\'s-hint\'>输入即搜:文件夹名 / 文件名 / 内容三维度,勾选 .* 切正则</div>';return}"
        r"if(!res.hits.length){box.innerHTML='<div class=\'s-hint\'>没有命中</div>';return}"
        r"box.innerHTML=res.hits.map(renderHit).join('')}"
        r"input.addEventListener('input',function(){clearTimeout(tm);tm=setTimeout(run,200)});"
        r"re.addEventListener('change',run);"
        r"function mark(s){"
        r"s=String(s);var idx,len;"
        r"if(re.checked){var m;try{m=s.match(new RegExp(input.value.trim(),'i'))}catch(e){return escHtml(s)}"
        r"if(!m)return escHtml(s);idx=m.index;len=m[0].length}"
        r"else{var ql=input.value.trim().toLowerCase();idx=s.toLowerCase().indexOf(ql);len=ql.length}"
        r"if(idx<0||!len)return escHtml(s);"
        r"return escHtml(s.slice(0,idx))+'<mark>'+escHtml(s.slice(idx,idx+len))+'</mark>'+escHtml(s.slice(idx+len))}"
        r"function ctxHtml(text,ln,span){"
        r"var lines=text.split('\n'),lo=Math.max(0,ln-span),hi=Math.min(lines.length-1,ln+span),out=[];"
        r"for(var i=lo;i<=hi;i++)out.push('<div class=\'s-line'+(i===ln?' hit':'')+'\'><span class=\'n\'>'+(i+1)+'</span><span class=\'t\'>'+(i===ln?mark(lines[i]):escHtml(lines[i]))+'</span></div>');"
        r"return out.join('')}"
        r"function renderHit(h){"
        r"var d='<span class=\'s-dim '+h.dim+'\'>'+h.dim+'</span>';"
        r"if(h.dim==='content'){"
        r"var text=SEARCH[h.k];"
        r"var rows=h.lines.map(function(ln){"
        r"return '<div class=\'s-line-wrap\' data-k=\"'+escHtml(h.k)+'\" data-ln=\"'+ln+'\">'"
        r"+ctxHtml(text,ln,2)+'</div>'}).join('');"
        r"var more=h.more?'<button type=\'button\' class=\'s-more\' data-k=\"'+escHtml(h.k)+'\">还有 '+h.more+' 条</button>':'';"
        r"return '<div class=\'s-item\'><div class=\'s-top\'>'+d+'<span class=\'s-path\'>'+escHtml(h.k)+'</span></div>'+rows+more+'</div>'}"
        r"var clickable=(h.dim==='file'&&window._pvHas&&window._pvHas(h.k))||h.dim==='folder';"
        r"return '<div class=\'s-item'+(clickable?'':' static')+''"
        r"+(clickable?' data-k=\"'+escHtml(h.k)+'\" data-dim=\"'+h.dim+'\"':'')"
        r"+'><div class=\'s-top\'>'+d+'<span class=\'s-path\'>'+escHtml(h.k)+'</span></div></div>'}"
        r"function expand(el){el.innerHTML=ctxHtml(SEARCH[el.dataset.k],+el.dataset.ln,10);el.classList.add('exp')}"
        r"function jumpTo(k,ln){"
        r"window._openPv(k);"
        r"var body=document.getElementById('pvBody');"
        r"var els=body.querySelectorAll('[data-ln]'),best=null,bestV=-1;"
        r"for(var i=0;i<els.length;i++){var v=+els[i].getAttribute('data-ln');if(v<=ln&&v>bestV){best=els[i];bestV=v}}"
        r"var old=body.querySelector('.s-hl');if(old)old.classList.remove('s-hl');"
        r"if(best){best.classList.add('s-hl');if(best.scrollIntoView)best.scrollIntoView({block:'center'})}}"
        r"box.addEventListener('click',function(e){"
        r"var line=e.target.closest('.s-line-wrap'),more=e.target.closest('.s-more');"
        r"if(more){"
        r"var all=window.tpSearch(SEARCH,input.value.trim(),re.checked,1e9).hits.filter(function(h){return h.k===more.dataset.k&&h.dim==='content'})[0];"
        r"if(all){more.outerHTML=all.lines.map(function(ln){"
        r"return '<div class=\'s-line-wrap exp\' data-k=\"'+escHtml(all.k)+'\" data-ln=\"'+ln+'\">'+ctxHtml(SEARCH[all.k],ln,2)+'</div>'}).join('')}"
        r"return}"
        r"if(line){"
        r"var k=line.dataset.k;"
        r"if(window._pvHas&&window._pvHas(k)){close();jumpTo(k,+line.dataset.ln)}else expand(line);return}"
        r"var item=e.target.closest('.s-item[data-k]');if(!item)return;"
        r"var kk=item.dataset.k;"
        r"if(item.dataset.dim==='folder'){"
        r"var seg=kk.split('/')[0];"
        r"if(window.TPDATA&&TPDATA[seg]){location.hash='#/feature-'+seg;close()}"
        r"else if(seg==='research'||seg==='report'||seg==='session'||seg==='memory'){location.hash='#/'+seg;close();"
        r"setTimeout(function(){var a=document.querySelector('.view.on a[href^=\"'+seg+'/\"]');"
        r"if(a&&a.scrollIntoView){a.scrollIntoView({block:'center'});a.classList.add('s-flash');setTimeout(function(){a.classList.remove('s-flash')},1600)}},0)}"
        r"return}"
        r"if(window._pvHas(kk)){close();window._openPv(kk)}"
        r"});"
        r"})();</script>",
        "<script>(function(){"
        "var TPDATA={};try{TPDATA=JSON.parse(document.getElementById('tp-data').textContent)}catch(e){tpErr('json:tp-data',e.message)}"
        "window.TPDATA=TPDATA;"
        "var STZH={done:'已完成',active:'进行中',open:'可开工',blocked:'被阻塞'};"
        "var STC={done:'#7ba888',active:'#c08a3e',open:'#6aa5e3',blocked:'#c98a80'};"
        r"function escMd(s){return String(s).replace(/\|/g,'\\|').replace(/\n/g,' ')}"
        "function clip(s,n){s=String(s);return s.length>n?s.slice(0,n-1)+'…':s}"
        "function progMd(name){var d=TPDATA[name];if(!d)return '';"
        "var c={done:0,active:0,open:0,blocked:0};"
        "d.tasks.forEach(function(t){c[t.st]++});"
        "var n=d.tasks.length,pct=n?Math.round(c.done*100/n):0;"
        "var L=['### '+name+(d.is_map?'(wayfinder 地图)':'')+' · 进度','','"
        "共 '+n+' 张:已完成 '+c.done+' · 进行中 '+c.active+' · 可开工 '+c.open+' · 被阻塞 '+c.blocked+'(进度 '+pct+'%)'"
        "+(d.tasks.some(function(t){return t.f})?' · 另有未建票 '+d.tasks.filter(function(t){return t.f}).length+' 张':'')+'','"
        "| 票 | 标题 | 状态 | 阻塞于 |','|---|---|---|---|'];"
        "d.tasks.forEach(function(t){L.push('| '+t.tid+' | '+escMd(t.title)+' | '+STZH[t.st]+' | '+(t.deps.length?t.deps.join('、'):'—')+' |')});"
        r"return L.join('\n')}"
        "function tableMd(name){var d=TPDATA[name];if(!d)return '';"
        "var L=['### '+name+' · 票表','','| 票 | 标题 | 状态 | 阻塞于 |','|---|---|---|---|'];"
        "d.tasks.forEach(function(t){L.push('| '+t.tid+' | '+escMd(t.title)+' | '+STZH[t.st]+' | '+(t.deps.length?t.deps.join('、'):'—')+' |')});"
        r"return L.join('\n')}"
        "function depsMd(name){var d=TPDATA[name];if(!d)return '';"
        "var L=['### '+name+' · 依赖','','```mermaid'];"
        "L.push(d.mmd||'graph TD');L.push('```');"
        "var rel=d.tasks.filter(function(t){return t.deps.length});"
        "if(rel.length){L.push('');L.push('阻塞关系:');"
        "rel.forEach(function(t){L.push('- '+t.tid+' 被 '+t.deps.join('、')+' 阻塞')})}"
        r"return L.join('\n')}"
        "function toast(msg,err){var t=document.getElementById('tpToast');"
        "t.textContent=msg;t.classList.toggle('err',true===err);t.classList.add('show');"
        "clearTimeout(t._h);t._h=setTimeout(function(){t.classList.remove('show')},1800)}"
        "function copyText(txt,label){navigator.clipboard.writeText(txt).then("
        "function(){toast('已复制'+label)},function(){tpErr('copy','复制'+label+'失败');toast('复制失败',true)})}"
        "var eb=document.getElementById('tpErrBadge'),ep=document.getElementById('tpErrPanel');"
        "window.tpErrRender=function(){eb.hidden=!TP_ERRS.length;eb.textContent=TP_ERRS.length+' 个错误';"
        "document.getElementById('tpErrList').textContent=TP_ERRS.join('\\n')};"
        "eb.addEventListener('click',function(){ep.hidden=!ep.hidden});"
        "document.getElementById('tpErrCopy').addEventListener('click',function(){copyText(TP_ERRS.join('\\n'),'错误')});"
        "tpErrRender();"
        r"function svgPngBlob(svg,cb){var r={width:+svg.getAttribute('width')||svg.getBoundingClientRect().width,height:+svg.getAttribute('height')||svg.getBoundingClientRect().height};"
        "var s=new XMLSerializer().serializeToString(svg);"
        "var url=URL.createObjectURL(new Blob([s],{type:'image/svg+xml;charset=utf-8'}));"
        "var img=new Image();"
        "img.onload=function(){var c=document.createElement('canvas');"
        "c.width=Math.max(1,Math.round(r.width*2));c.height=Math.max(1,Math.round(r.height*2));"
        "var x=c.getContext('2d');"
        "x.fillStyle=getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()||'#141719';"
        "x.fillRect(0,0,c.width,c.height);x.drawImage(img,0,0,c.width,c.height);"
        "URL.revokeObjectURL(url);c.toBlob(function(b){cb(b)},'image/png')};"
        "img.onerror=function(){URL.revokeObjectURL(url);cb(null)};img.src=url}"
        "function copyDepsImg(name){"
        "var pre=document.querySelector(\"pre.mmd[data-spec='\"+name.replace(/'/g,'')+\"']\");"
        "var svg=pre&&pre.querySelector('svg');"
        "if(!svg){toast('没有依赖图',true);return}"
        "var vb=svg.viewBox&&svg.viewBox.baseVal;"
        "var clone=svg.cloneNode(true);clone.removeAttribute('style');"
        "if(vb&&vb.width){clone.setAttribute('width',vb.width);clone.setAttribute('height',vb.height)}"
        "svgPngBlob(clone,function(b){"
        "if(!b){tpErr('copy','依赖图转 PNG 失败');toast('复制失败',true);return}"
        "try{navigator.clipboard.write([new ClipboardItem({'image/png':b})]).then("
        "function(){toast('已复制依赖图')},function(e){tpErr('copy','复制依赖图失败');toast('复制失败',true)})"
        "}catch(e){tpErr('copy','复制依赖图: '+e.message);toast('复制失败',true)}})}"
        "function clipCard(name){var d=TPDATA[name];if(!d)return null;"
        "var W=1080,RH=40,HH=48,TH=68,pad=24;"
        "var H=TH+HH+d.tasks.length*RH+pad*2;"
        "var c=document.createElement('canvas');c.width=W;c.height=H;"
        "var x=c.getContext('2d');"
        "x.fillStyle='#141719';x.fillRect(0,0,W,H);"
        "x.fillStyle='#e8ecef';"
        "x.font='600 26px \"Maple Mono\",\"JetBrains Mono\",ui-monospace,monospace';"
        "x.fillText(clip(name,40),pad,TH-20);"
        "var y=TH;x.fillStyle='#1c2126';x.fillRect(pad,y,W-pad*2,HH);"
        "x.fillStyle='#8b96a2';x.font='600 15px -apple-system,BlinkMacSystemFont,sans-serif';"
        "x.fillText('票',pad+16,y+30);x.fillText('标题',pad+100,y+30);"
        "x.fillText('状态',pad+600,y+30);x.fillText('阻塞于',pad+740,y+30);"
        "d.tasks.forEach(function(t,i){var yy=y+HH+i*RH;"
        "if(i%2){x.fillStyle='rgba(255,255,255,.03)';x.fillRect(pad,yy,W-pad*2,RH)}"
        "x.fillStyle='#e8ecef';x.font='15px -apple-system,BlinkMacSystemFont,sans-serif';"
        "x.fillText(t.tid,pad+16,yy+26);x.fillText(clip(t.title,36),pad+100,yy+26);"
        "x.fillStyle=STC[t.st]||'#e8ecef';x.font='600 15px -apple-system,BlinkMacSystemFont,sans-serif';"
        "x.fillText(STZH[t.st],pad+600,yy+26);"
        "x.fillStyle='#8b96a2';x.font='15px -apple-system,BlinkMacSystemFont,sans-serif';"
        "x.fillText(t.deps.length?t.deps.join('、'):'—',pad+740,yy+26)});"
        "return c}"
        "function copyTableImg(name){var c=clipCard(name);"
        "if(!c){toast('没有票',true);return}"
        "c.toBlob(function(b){"
        "try{navigator.clipboard.write([new ClipboardItem({'image/png':b})]).then("
        "function(){toast('已复制表格图片')},function(){tpErr('copy','复制表格图片失败');toast('复制失败',true)})"
        "}catch(e){tpErr('copy','复制表格图片: '+e.message);toast('复制失败',true)}},'image/png')}"
        "function wireShare(){"
        "document.querySelectorAll('[data-share]:not([data-wired])').forEach(function(b){"
        "b.dataset.wired=1;"
        "b.addEventListener('click',function(e){e.stopPropagation();"
        "var w=b.dataset.share,s=b.dataset.spec;"
        "if(w==='progress')copyText(progMd(s),'进度');"
        "else if(w==='deps-md')copyText(depsMd(s),'依赖');"
        "else if(w==='deps-img')copyDepsImg(s);"
        "else if(w==='table-md')copyText(tableMd(s),'表格文字');"
        "else if(w==='table-img')copyTableImg(s)})})}"
        "function wireHover(){"
"document.querySelectorAll('.share-wrap:not([data-hw])').forEach(function(w){"
"w.dataset.hw=1;"
"w.addEventListener('mouseenter',function(){clearTimeout(w._t);w.classList.add('open')});"
"w.addEventListener('mouseleave',function(){w._t=setTimeout(function(){"
"w.classList.remove('open')},350)})})}"
"wireHover();"
"if(document.readyState!='loading')wireShare();"
"else document.addEventListener('DOMContentLoaded',wireShare);"
"window._copyDepsImg=copyDepsImg;"
        "})();</script>",

        "<script>(function(){var root=document.documentElement,btn=document.getElementById('themeToggle');"
        "function set(t){root.dataset.theme=t;btn.textContent=t==='dark'?'亮色':'深色';"
        "if(window.paintMmd)window.paintMmd();"
        "try{localStorage.setItem('tp-theme',t)}catch(e){}}"
        "set(root.dataset.theme||'light');"
        "btn.addEventListener('click',function(){set(root.dataset.theme==='dark'?'light':'dark')});})();</script>",
        # KPI 数字滚动 + 输入即滤:过滤所有表格行(⌘K 已归全局搜索覆盖层)
        "<script>(function(){"
        "document.querySelectorAll('.kpi [data-n]').forEach(function(el){"
        "var n=+el.dataset.n,t0=performance.now();"
        "requestAnimationFrame(function tick(t){"
        "var p=Math.min((t-t0-350)/800,1);"
        "if(p>=0)el.textContent=Math.round(n*(1-Math.pow(1-p,3)));"
        "if(p<1)requestAnimationFrame(tick)});});"
        "var box=document.getElementById('tpFilter');if(box){"
        "var rows=[].slice.call(document.querySelectorAll('tbody tr'));"
        "box.addEventListener('input',function(){"
        "var q=box.value.trim().toLowerCase();"
        "rows.forEach(function(r){"
        "r.style.display=!q||r.textContent.toLowerCase().indexOf(q)>=0?'':'none'})})}})();</script>",
        # hash 路由:每个 tab/菜单项是独立视图;#/路由切换,浏览器前进后退可用,未知路由回落总览
        "<script>(function(){"
        "var views={};document.querySelectorAll('.view').forEach(function(v){views[v.dataset.route]=v});"
        "var links=[].slice.call(document.querySelectorAll('.pagebar .tabs a[href^=\\'#/\\'],.nav a[href^=\\'#/\\']'));"
        "function setActive(route){"
        "links.forEach(function(a){a.classList.toggle('on',a.getAttribute('href')==='#/'+route)})}"
        "function show(route){"
        "if(!views[route])route='overview';"
        "Object.keys(views).forEach(function(k){views[k].classList.toggle('on',k===route)});"
        "setActive(route);if(window._closePv)window._closePv();if(window._closeMmd)window._closeMmd();if(window._mmdShow)window._mmdShow(views[route]);window.scrollTo(0,0)}"
        # 浏览器会把 hash 里的中文 percent-encode,先解码再匹配 data-route
        "function current(){var h=location.hash.replace(/^#\\//,'');"
        "try{h=decodeURIComponent(h)}catch(e){};return h||'overview'}"
        "window.addEventListener('hashchange',function(){show(current())});"
        "show(current());"
        "})();</script>",
        # 侧栏一级分组折叠
        "<script>document.querySelectorAll('[data-navcap]').forEach(function(h){"
        "h.addEventListener('click',function(){h.classList.toggle('closed')})});</script>",
        # 页内预览:点任何嵌入了原文的链接,居中弹窗渲染;没有嵌入的回退新标签。
        # md 走 renderMd,csv/tsv/json/yaml 走内置美化,标题用生成期 tp-titles
        r"<script>(function(){"
        r"var PV={};try{PV=JSON.parse(document.getElementById('tp-files').textContent)}catch(e){tpErr('json:tp-files',e.message)}"
        r"var TITLES={};try{TITLES=JSON.parse(document.getElementById('tp-titles').textContent)}catch(e){tpErr('json:tp-titles',e.message)}"
        r"var IMGS={};try{IMGS=JSON.parse(document.getElementById('tp-imgs').textContent)}catch(e){tpErr('json:tp-imgs',e.message)}"
        r"var wrap=document.getElementById('pvWrap'),body=document.getElementById('pvBody'),"
        r"title=document.getElementById('pvTitle'),raw=document.getElementById('pvRaw');"
        r"function escHtml(s){return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\"/g,'&quot;')}"
        r"var pvDir='';var IEXT=/^(png|jpg|jpeg|gif|svg|webp|bmp|ico|avif)$/;"
        r"function isMedia(k){return /^(mp4|m4v|mov|webm|pdf)$/.test(extOf(k))||IEXT.test(extOf(k))}"
        # 预览文件内的相对链接按「所在文件目录」解析成仓库相对键(pvDir 在 openPv 里设置)
        r"function pvResolve(h){h=String(h).replace(/^file:\/\//,'').replace(/^\.\//,'');"
        # 仓库根相对的 .scratch/ 写法:剥前缀按 scratch 根归一化,不解成 <feature>/.scratch/
        r"if(h.indexOf('.scratch/')===0)h='./'+h.slice(9);"
        r"var parts=(((pvDir&&h.indexOf('./')!==0)?pvDir+'/':'')+h).split('/'),out=[];"
        r"for(var i=0;i<parts.length;i++){var p=parts[i];if(!p||p==='.')continue;if(p==='..')out.pop();else out.push(p)}"
        r"return out.join('/')}"
        # srcdoc iframe 没有 URL 基准:注入 <base> 指到被预览文件本身(?v=a 这类
        # query-only 相对解析落回该文件,而非所在目录);本地链接点击回传父页弹窗,
        # ? 开头的不拦,交给 base 解析成「当前文件带 query」的真导航
        r"function injectBase(s,furl){var b='<base href=\"'+furl+'\"><script>document.addEventListener(\"click\",function(e){var a=e.target.closest?e.target.closest(\"a\"):null;if(!a)return;"
        r"var h=a.getAttribute(\"href\")||\"\";if(!/^(https?:|mailto:|javascript:|#|data:|\?)/i.test(h)){e.preventDefault();parent.postMessage({tpPreview:h},\"*\")}},true);<\/script>';"
        r"if(/<head[^>]*>/i.test(s))return s.replace(/<head[^>]*>/i,function(m){return m+b});"
        r"if(/<html[^>]*>/i.test(s))return s.replace(/<html[^>]*>/i,function(m){return m+b});"
        r"return b+s}"
        r"function inline(s){return s"
        r".replace(/`([^`]+)`/g,'<code>$1</code>')"
        r".replace(/\*\*([^*]+)\*\*/g,'<b>$1</b>')"
        r".replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g,function(m,t,u){var k=/^(https?:|data:|file:)/i.test(u)?u:pvResolve(u);return '<img class=\"pv-img\" src=\"'+(IMGS[k]||k)+'\" alt=\"'+t+'\">'})"
        # 本地相对链接 pvResolve 进通道由拦截器接进弹窗;http(s)/mailto/# 锚点保持原样走浏览器默认新标签
        r".replace(/\[([^\]]+)\]\(([^)\s]+)\)/g,function(m,t,u){var ext=/^(https?:|mailto:|#)/i.test(u);return '<a href=\"'+(ext?u:pvResolve(u))+'\" target=\"_blank\" rel=\"noopener\">'+t+'</a>'})}"
        r"function renderMd(src){"
        r"var L=escHtml(src).split('\n'),out=[],i=0;"
        r"function cells(r){r=r.replace(/^\s*\|/,'').replace(/\|\s*$/,'');"
        r"return r.split('|').map(function(c){return inline(c.trim())})}"
        r"while(i<L.length){var s=L[i],ln0=i;"
        r"if(/^```/.test(s)){var buf=[];i++;while(i<L.length&&!/^```/.test(L[i])){buf.push(L[i]);i++}i++;"
        r"out.push('<pre data-ln=\"'+ln0+'\"><code>'+buf.join('\n')+'</code></pre>');continue}"
        r"var h=s.match(/^(#{1,4})\s+(.*)/);"
        r"if(h){out.push('<h'+h[1].length+' data-ln=\"'+ln0+'\">'+inline(h[2])+'</h'+h[1].length+'>');i++;continue}"
        r"if(/^\s*(-{3,}|\*{3,})\s*$/.test(s)){out.push('<hr data-ln=\"'+ln0+'\">');i++;continue}"
        r"if(/^>/.test(s)){var b=[];while(i<L.length&&/^>/.test(L[i])){b.push(L[i].replace(/^>\s?/,''));i++}"
        r"out.push('<blockquote data-ln=\"'+ln0+'\">'+inline(b.join(' '))+'</blockquote>');continue}"
        r"if(s.indexOf('|')>=0&&i+1<L.length&&/^\s*\|?[\s:|-]+\|?\s*$/.test(L[i+1])&&L[i+1].indexOf('-')>=0){"
        r"var rows=[];while(i<L.length&&L[i].indexOf('|')>=0){rows.push(L[i]);i++}"
        r"var t='<table data-ln=\"'+ln0+'\"><thead><tr>'+cells(rows[0]).map(function(c){return '<th>'+c+'</th>'}).join('')+'</tr></thead><tbody>';"
        r"for(var r=2;r<rows.length;r++){t+='<tr>'+cells(rows[r]).map(function(c){return '<td>'+c+'</td>'}).join('')+'</tr>'}"
        r"out.push(t+'</tbody></table>');continue}"
        r"var ml=s.match(/^(\s*)([-*]|\d+\.)\s+(.*)/);"
        r"if(ml){var ol=/\d/.test(ml[2]),tag=ol?'ol':'ul',items=[];"
        r"while(i<L.length){var m2=L[i].match(/^(\s*)([-*]|\d+\.)\s+(.*)/);"
        r"if(!m2||(/\d/.test(m2[2]))!==ol)break;"
        r"var cb=m2[3].match(/^\[([ xX~/\-])\]\s+(.*)/);"
        r"if(cb){var ck=/[xX]/.test(cb[1])?' checked':'';"
        r"items.push('<li><input type=\"checkbox\" disabled'+ck+'> '+inline(cb[2])+'</li>')}"
        r"else items.push('<li>'+inline(m2[3])+'</li>');i++}"
        r"out.push('<'+tag+' data-ln=\"'+ln0+'\">'+items.join('')+'</'+tag+'>');continue}"
        r"if(!s.trim()){i++;continue}"
        r"var para=[s];i++;"
        r"while(i<L.length&&L[i].trim()&&!/^(#{1,4}\s|```|>|\s*([-*]|\d+\.)\s)/.test(L[i])&&L[i].indexOf('|')<0){para.push(L[i]);i++}"
        r"out.push('<p data-ln=\"'+ln0+'\">'+inline(para.join('<br>'))+'</p>')}"
        r"return out.join('\n')}"
        # csv/tsv 解析成表格(支持 "" 转义);解析失败回退原文 pre
        r"function parseCsv(src,sep){var rows=[[]],r=0,cur='',q=false,i;"
        r"for(i=0;i<src.length;i++){var ch=src.charAt(i);"
        r"if(q){if(ch==='\"'){if(src.charAt(i+1)==='\"'){cur+='\"';i++}else q=false}else cur+=ch}"
        r"else if(ch==='\"')q=true;"
        r"else if(ch===sep){rows[r].push(cur);cur=''}"
        r"else if(ch==='\n'){rows[r].push(cur);rows.push([]);r++;cur=''}"
        r"else if(ch!=='\r')cur+=ch}"
        r"rows[r].push(cur);"
        r"return rows.filter(function(row){return !(row.length===1&&row[0]==='')})}"
        r"function renderCsv(src,sep){var rows=parseCsv(src,sep);"
        r"if(!rows.length)return '<pre>'+escHtml(src)+'</pre>';"
        r"var h='<table><thead><tr>'+rows[0].map(function(c){return '<th>'+escHtml(c)+'</th>'}).join('')+'</tr></thead><tbody>';"
        r"for(var i=1;i<rows.length;i++)h+='<tr>'+rows[i].map(function(c){return '<td>'+escHtml(c)+'</td>'}).join('')+'</tr>';"
        r"return h+'</tbody></table>'}"
        # json 缩进美化 + 基本高亮:键/字符串/字面量/数字,一次替换避免嵌套重包
        r"function renderJson(s){var o;try{o=JSON.parse(s)}catch(e){return '<pre>'+escHtml(s)+'</pre>'}"
        r"var t=escHtml(JSON.stringify(o,null,2))"
        r".replace(/&quot;([\s\S]*?)&quot;(\s*:)|&quot;([\s\S]*?)&quot;/g,function(m,k,c,str){"
        r"return k!=null?'<span class=\"jkey\">&quot;'+k+'&quot;</span>'+c"
        r":'<span class=\"jstr\">&quot;'+str+'&quot;</span>'})"
        r".replace(/\b(true|false|null)\b/g,'<span class=\"jnum\">$1</span>')"
        r".replace(/(^|[\s,\[])(-?\d+(?:\.\d+)?)(?=$|[\s,\]])/g,'$1<span class=\"jnum\">$2</span>');"
        r"return '<pre><code>'+t+'</code></pre>'}"
        # yaml 基本高亮:注释行整行、键、引号字符串、数字
        r"function hlYaml(src){return src.split('\n').map(function(l){"
        r"var e=escHtml(l);"
        r"if(/^\s*#/.test(l))return '<span class=\"jcom\">'+e+'</span>';"
        r"e=e.replace(/^(\s*(?:-\s+)?)([^:#]+?)(:)(\s|$)/,'$1<span class=\"jkey\">$2</span>$3$4');"
        r"e=e.replace(/(&quot;[\s\S]*?&quot;|'[^']*')/g,'<span class=\"jstr\">$1</span>');"
        r"e=e.replace(/(^|\s)(-?\d+(?:\.\d+)?)(?=$|\s)/g,'$1<span class=\"jnum\">$2</span>');"
        r"return e}).join('\n')}"
        r"function extOf(k){var m=k.toLowerCase().match(/\.([a-z0-9]+)$/);return m?m[1]:''}"
        # file:// 下 iframe 加载失败多数不触发 error 事件(浏览器显示错误页但不通知父页),此处只能兜住会触发的情形
        r"function ifErr(k){var f=body.querySelector('iframe');if(f)f.addEventListener('error',function(){tpErr('iframe',k)})}"
        r"function openPv(k){title.textContent=TITLES[k]||k;raw.href=k;pvDir=k.indexOf('/')>=0?k.slice(0,k.lastIndexOf('/')):'';"
        r"var img=IMGS[k],ext=extOf(k);"
        r"if(img||IEXT.test(ext)){body.innerHTML='<img class=\"pv-img\" src=\"'+(img||k)+'\" alt=\"\">';body.scrollTop=0;wrap.classList.add('open');return}"
        # 视频:相对路径 src 直接播放;浏览器解不了的编码(如部分 mov)监听
        # error 事件降级成 ↗ 外链;不吃预算、不内嵌
        r"if(/^(mp4|m4v|mov|webm)$/.test(ext)){var v=document.createElement('video');v.controls=true;v.preload='metadata';v.src=k;"
        r"v.addEventListener('error',function(){body.innerHTML='<p class=\"pv-fallback\">该格式无法在浏览器播放 <a href=\"'+escHtml(k)+'\" target=\"_blank\" rel=\"noopener\">↗</a></p>'});"
        r"body.innerHTML='';body.appendChild(v);body.scrollTop=0;wrap.classList.add('open');return}"
        r"if(ext==='pdf'){body.innerHTML='<iframe class=\"pv-frame\" src=\"'+escHtml(k)+'\"></iframe>';body.scrollTop=0;wrap.classList.add('open');ifErr(k);return}"
        r"var s=PV[k]||'(空文件)',html;"
        r"if(ext==='html'){var furl='file://'+location.pathname.replace(/[^/]*$/,'')+k.replace(/^\.\//,'');body.innerHTML='<iframe class=\"pv-frame\" srcdoc=\"'+escHtml(injectBase(s,furl))+'\" sandbox=\"allow-scripts allow-same-origin\"></iframe>';body.scrollTop=0;wrap.classList.add('open');ifErr(k);return}"
        r"if(ext==='csv'||ext==='tsv')html=renderCsv(s,ext==='tsv'?'\t':',');"
        r"else if(ext==='json')html=renderJson(s);"
        r"else if(ext==='yaml'||ext==='yml')html='<pre><code>'+hlYaml(s).split('\n').map(function(l,j){return '<span class=\"sl\" data-ln=\"'+j+'\">'+l+'</span>'}).join('')+'</code></pre>';"
        r"if(ext==='md'||ext==='markdown')html=renderMd(s);"
        # 未知文本扩展:原文 pre 展示(等宽,pre 自带 overflow-x 横向滚动)
        r"else html='<pre>'+escHtml(s).split('\n').map(function(l,j){return '<span class=\"sl\" data-ln=\"'+j+'\">'+l+'</span>'}).join('')+'</pre>';"
        r"body.innerHTML=html;body.scrollTop=0;wrap.classList.add('open')}"
        r"function closePv(){wrap.classList.remove('open')}window._closePv=closePv;window._openPv=openPv;window._pvHas=function(k){return PV.hasOwnProperty(k)};"
        r"document.getElementById('pvClose').addEventListener('click',closePv);"
        r"wrap.addEventListener('click',function(e){if(e.target===wrap)closePv()});"
        r"document.addEventListener('keydown',function(e){if(e.key==='Escape')closePv()});"
        r"document.addEventListener('click',function(e){"
        r"var a=e.target.closest?e.target.closest('a'):null;if(!a)return;"
        r"var href=a.getAttribute('href')||'';"
        # 弹窗头「新标签打开」是真导航出口,不吃拦截;其余通道内链接拦进弹窗
        r"if(a.id==='pvRaw')return;"
        r"if(a.target==='_blank'&&(PV.hasOwnProperty(href)||IMGS.hasOwnProperty(href)||isMedia(href))&&!e.metaKey&&!e.ctrlKey){"
        r"e.preventDefault();openPv(href)}});"
        # iframe 预览里点本地链接回传父页:在通道内走同一弹窗,不在通道内真开新标签
        r"window.addEventListener('message',function(e){var h=e.data&&e.data.tpPreview;if(!h)return;"
        r"var k=pvResolve(h);"
        r"if(PV.hasOwnProperty(k)||IMGS.hasOwnProperty(k)||isMedia(k)){openPv(k)}else if(!window.open(k,'_blank'))tpErr('window.open','被拦截: '+k)});"
        r"})();</script>",
        LEDGER_JS,
        "<script>" + MERMAID_JS + "</script>",
        "<script>(function(){ if (!window.mermaid) return;"
        "var m = window.mermaid.default || window.mermaid;"
        # mermaid bakes classDef colours into inline style="fill:... !important",
        # so the page repaints nodes itself — and again on theme switch.
        "window.paintMmd = function(){"
        "var light = document.documentElement.dataset.theme === 'light';"
        "var F = light ? {done:'#d7dce0', active:'#c08a3e', open:'#2f6fb5', blocked:'#9ba5af'}"
        "              : {done:'#3b444d', active:'#b5813a', open:'#2f6fb5', blocked:'#66707a'};"
        "document.querySelectorAll('.mmd g.node').forEach(function(g){"
        "var cls = g.getAttribute('class') || '';"
        "Object.keys(F).forEach(function(k){"
        "if (cls.indexOf(k) < 0) return;"
        "g.querySelectorAll('rect,polygon').forEach(function(r){ r.setAttribute('style', 'fill:'+F[k]); });"
        "g.querySelectorAll('text').forEach(function(t){"
        "t.setAttribute('style', 'fill:'+(light?'#16191c':'#ffffff')+';font-weight:600;font-size:14px'); });"
        "});});};"
        # per-diagram buttons: copy the mermaid source / open the zoom viewer.
        # sources must be captured before run() replaces the pre's content,
        # buttons must be injected after — so capture now, inject in then().
        "var viewer = document.getElementById('mmdViewer'), stage = document.getElementById('mmdStage');"
        "var pres = document.querySelectorAll('pre.mmd');"
        "for (var i = 0; i < pres.length; i++) {"
        "pres[i].id = 'mmd' + i;"
        "pres[i].dataset.src = pres[i].textContent; }"
        # 懒渲染:display:none 视图里 mermaid 量出 0 尺寸画坏图,改为视图首次显示才画
        "function paint(pre){"
        "if (!pre || pre.dataset.done) return; pre.dataset.done = '1';"
        "m.run({querySelector: '#' + pre.id}).then(function(){"
        "window.paintMmd(); addButtons(pre); })"
        ".catch(function(e){ console.warn('mermaid 渲染失败，依赖图显示源码', e); tpErr('mermaid', e && e.message || e); });}"
        "window._mmdShow = function(view){"
        "view.querySelectorAll('pre.mmd').forEach(paint); };"
        "document.querySelectorAll('.view.on pre.mmd').forEach(paint);"
        "function addButtons(pre){"
        "if (pre.dataset.btns) return; pre.dataset.btns = '1';"
        "function mk(label, fn){ var b = document.createElement('button');"
        "b.type = 'button'; b.className = 'mmd-zoom'; b.textContent = label;"
        "b.addEventListener('click', fn); pre.appendChild(b); }"
        "mk('复制', function(e){ e.stopPropagation(); var b = e.currentTarget;"
        "navigator.clipboard.writeText(pre.dataset.src).then(function(){"
        "b.textContent = '已复制'; setTimeout(function(){ b.textContent = '复制'; }, 1600);"
        "}, function(){ tpErr('copy','复制 mermaid 源码失败'); b.textContent = '失败'; setTimeout(function(){ b.textContent = '复制'; }, 1600); }); });"
        "mk('放大', function(){ openViewer(pre); });"
        "if(pre.dataset.spec)mk('复制图',function(e){e.stopPropagation();"
        "window._copyDepsImg&&window._copyDepsImg(pre.dataset.spec)});"
        "}"
        "var svg = null, tx = 0, ty = 0, sc = 1;"
        "function apply(){ if (svg) svg.style.transform = 'translate('+tx+'px,'+ty+'px) scale('+sc+')'; }"
        "function fit(){ if (!svg) return;"
        "var r = svg.getBoundingClientRect(), w = stage.clientWidth, h = stage.clientHeight;"
        "sc = Math.min(1, Math.min(w/r.width, h/r.height) * 0.92) || 1;"
        "tx = (w - r.width*sc)/2; ty = (h - r.height*sc)/2; apply(); }"
        "function openViewer(pre){ var el = pre.querySelector('svg'); if (!el) return;"
        "viewer.dataset.spec = pre.dataset.spec || '';"
        "stage.innerHTML = ''; svg = el.cloneNode(true); svg.removeAttribute('style');"
        "stage.appendChild(svg); viewer.classList.add('open'); fit(); }"
        "function closeViewer(){ viewer.classList.remove('open'); svg = null; stage.innerHTML = ''; }window._closeMmd=closeViewer;"
        "document.getElementById('mmdClose').addEventListener('click', closeViewer);"
        "document.addEventListener('keydown', function(e){ if (e.key === 'Escape') closeViewer(); else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'c' && viewer.classList.contains('open') && viewer.dataset.spec){ e.preventDefault(); window._copyDepsImg && window._copyDepsImg(viewer.dataset.spec); } });"
        "stage.addEventListener('wheel', function(e){ e.preventDefault();"
        "sc = Math.max(0.2, Math.min(8, sc * (e.deltaY < 0 ? 1.15 : 0.87))); apply(); }, {passive:false});"
        "stage.addEventListener('dblclick', fit);"
        "stage.addEventListener('pointerdown', function(e){"
        "var px = e.clientX - tx, py = e.clientY - ty;"
        "stage.classList.add('dragging'); stage.setPointerCapture(e.pointerId);"
        "function move(ev){ tx = ev.clientX - px; ty = ev.clientY - py; apply(); }"
        "function up(){ stage.classList.remove('dragging');"
        "stage.removeEventListener('pointermove', move); stage.removeEventListener('pointerup', up); }"
        "stage.addEventListener('pointermove', move); stage.addEventListener('pointerup', up); });"
        "m.initialize({startOnLoad:false, securityLevel:'strict', htmlLabels:false,"
        "themeVariables:{fontSize:'14px',"
        "fontFamily:'\\\"Maple Mono\\\",\\\"JetBrains Mono\\\",ui-monospace,monospace'}});"
        "})();</script>",
        "</body></html>",
    ]
    return "".join(out)


def main(argv: list[str]) -> int:
    root = Path(argv[1]).resolve() if len(argv) > 1 else Path.cwd()
    scratch = root / ".scratch"
    if not scratch.is_dir():
        print(f"没有 {scratch}，这个项目还没有 .scratch 目录。", file=sys.stderr)
        log_error("main", message=f"no .scratch dir: {scratch}")
        return 1

    efforts, unparsed, sessions = scan(scratch)
    out_path = scratch / "progress.html"
    # 写出压缩:minify_html(标签间空白与注释全剥)已是单文件 HTML 的文本层
    # 最高档,保持。不做 zlib/gzip 落盘:产物必须浏览器从 file:// 直开,
    # 压缩字节流会破坏单文件直开语义
    out_path.write_text(minify_html(render(efforts, unparsed, scratch, sessions)),
                        encoding="utf-8")
    print(out_path)
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main(sys.argv))
    except Exception as e:  # SystemExit 不是 Exception,正常退出码不受影响
        log_error("main", e)
        raise
