// A fast drop-in for makefun-diff 1.0.0.
//
// The patch it returns is makefun-diff's, line for line: the same line split, the
// same common prefix and suffix, the same Myers greedy search with the deletion
// winning a tie, and the same hunk layout. What is different is how the search
// is run. The reference keeps, for every depth and diagonal, a linked list of
// path objects and walks them; this module keeps the same search as integers:
// every distinct line is interned once to a small id, the furthest point of each
// diagonal at each depth is kept in one flat integer array per depth, and the
// edit script is recovered afterwards by walking that trace backwards. No
// object is built per step of the search, so the work is a tight numeric loop
// over the same diagonals the reference walks.
//
// The search below is the reference's rule, restated for integers. Positions
// are counts of lines consumed, not last-consumed indexes. For a depth d and a
// diagonal k (old lines consumed minus new lines consumed), the furthest point
// comes either from diagonal k - 1 one depth earlier, by deleting one old line,
// or from diagonal k + 1 one depth earlier, by inserting one new line. A move
// past the end of either text is no candidate. The deletion is taken when its
// reach is at least the insertion's reach less one (the reference compares the
// deletion's old position, after the move, with the insertion's old position,
// before it, so a tie goes to the deletion). From the point the move lands on,
// the path follows every pair of equal lines as far as they run. The first
// depth whose furthest point is the end of both texts is the edit distance,
// and the path that got there is the script.

const KEEP = 0;
const DEL = 1;
const INS = 2;

/** Kept lines a hunk shows before and after each change run. */
const CONTEXT = 3;

/**
 * A diagonal no path reached at a depth. This is the largest int32, so the
 * reach tests below read it as unreachable on their own: it is never less
 * than the old lines, and minus any diagonal it is never within the new
 * lines. Using it means the loop needs no separate "is it missing" test.
 */
const MISSING = 0x7fffffff;

/**
 * A text cut into lines, each line interned to an id shared with the other
 * text, so two lines are equal exactly when their ids are equal. A line's
 * identity is its text plus whether it ends with a newline, so the two maps
 * below keep those apart without building a new string for every line: the
 * part before the newline is the key, and which map it lands in says
 * whether the line had one. The parts are kept for the patch, which is the
 * only place a line's text is needed.
 */
class LineTable {
  constructor() {
    this.withNL = new Map();
    this.bare = new Map();
    this.nextId = 0;
  }

  idOf(part, hasNL) {
    const map = hasNL ? this.withNL : this.bare;
    let id = map.get(part);
    if (id === undefined) {
      id = this.nextId++;
      map.set(part, id);
    }
    return id;
  }

  cut(text) {
    const parts = text.split('\n');
    const last = parts.length - 1;
    const bare = parts[last] !== '';
    const count = bare ? parts.length : last;
    const ids = new Int32Array(count);
    for (let i = 0; i < count; i++) {
      ids[i] = this.idOf(parts[i], i < count - 1 || !bare);
    }
    return { parts, ids, count, bare };
  }
}

/**
 * The trace of the search, one flat integer array reused across cases so the
 * search allocates it once instead of once per depth per case. Depth d's
 * diagonals live at d * d + k + d: the depths before d hold d squared slots
 * between them. It grows by doubling when a search outruns it, copying the
 * trace so far, which keeps the same layout.
 */
let traceBuf = new Int32Array(0);
let traceCap = 0;

function ensureTrace(depth) {
  const need = (depth + 1) * (depth + 1);
  if (need <= traceBuf.length) return;
  let cap = traceCap <= 0 ? 4096 : traceCap * 2;
  while ((cap + 1) * (cap + 1) < need) cap *= 2;
  const grown = new Int32Array((cap + 1) * (cap + 1));
  grown.set(traceBuf.subarray(0, (traceCap + 1) * (traceCap + 1)));
  traceBuf = grown;
  traceCap = cap;
}

/**
 * The edit runs of the middle of two id arrays, the part left after the
 * caller stripped their common prefix and suffix. Each run is
 * { kind, count } with kind KEEP, DEL or INS, in order, runs of one kind
 * merged.
 */
function middleRuns(a, b) {
  const n = a.length;
  const m = b.length;

  // Depth 0: the run of equal lines from the start, at traceBuf[0].
  let x = 0;
  while (x < n && x < m && a[x] === b[x]) x++;
  traceBuf[0] = x;
  if (x === n && x === m) return [];

  let found = -1;
  let finalK = 0;
  for (let d = 1; d <= n + m; d++) {
    ensureTrace(d);
    // Depth d's diagonals live at d * d + k + d, the previous depth's at
    // (d - 1) * (d - 1) + k + d - 1. Every slot of this depth is written
    // below, so no fill is needed: a diagonal neither candidate reaches
    // keeps MISSING, written out by hand.
    const base = d * d;
    const prevBase = (d - 1) * (d - 1);
    // The deletion's source for this diagonal is the insertion's source of
    // the diagonal two before it, so it is carried along instead of read
    // again: delVal at this k is the insVal of k - 2.
    let delVal = MISSING;
    for (let k = -d, idx = 0; k <= d; k += 2, idx += 2) {
      const insVal = k < d ? traceBuf[prevBase + idx] : MISSING;
      const mayDel = delVal < n;
      const mayIns = insVal - k <= m;
      if (!mayDel && !mayIns) {
        traceBuf[base + idx] = MISSING;
        delVal = insVal;
        continue;
      }
      let at;
      if (mayDel && (!mayIns || delVal + 1 >= insVal)) at = delVal + 1;
      else at = insVal;
      let along = at - k;
      while (at < n && along < m && a[at] === b[along]) {
        at++;
        along++;
      }
      traceBuf[base + idx] = at;
      if (at === n && along === m) {
        found = d;
        finalK = k;
        break;
      }
      delVal = insVal;
    }
    if (found >= 0) break;
  }
  if (found < 0) throw new Error('diff: the search ended without reaching both ends');

  // Walk the trace backwards from the end. At each depth the run of equal
  // lines is the gap between where the depth's edit landed and where the
  // trace says the depth ended; the edit itself is the one the forward
  // search chose at that diagonal, recomputed from the same two stored
  // points and the same tie rule.
  const ops = [];
  let px = n;
  let py = m;
  let pk = finalK;
  for (let d = found; d >= 1; d--) {
    const prevBase = (d - 1) * (d - 1);
    const fromDel = pk > -d ? traceBuf[prevBase + pk + d - 2] : MISSING;
    const fromIns = pk < d ? traceBuf[prevBase + pk + d] : MISSING;
    const mayDel = fromDel < n;
    const mayIns = fromIns - pk <= m;
    let landX;
    let landY;
    let kind;
    if (mayDel && (!mayIns || fromDel + 1 >= fromIns)) {
      kind = DEL;
      landX = fromDel + 1;
      landY = landX - pk;
    } else {
      kind = INS;
      landX = fromIns;
      landY = landX - pk;
    }
    const kept = px - landX;
    if (kept > 0) ops.push({ kind: KEEP, count: kept });
    ops.push({ kind, count: 1 });
    if (kind === DEL) {
      px = fromDel;
      py = fromDel - (pk - 1);
      pk = pk - 1;
    } else {
      px = fromIns;
      py = fromIns - (pk + 1);
      pk = pk + 1;
    }
  }
  if (px > 0) ops.push({ kind: KEEP, count: px });

  // The walk recorded the script from the end backwards; turn it round and
  // merge runs of one kind.
  ops.reverse();
  const runs = [];
  for (const op of ops) {
    const last = runs[runs.length - 1];
    if (last !== undefined && last.kind === op.kind) last.count += op.count;
    else runs.push({ kind: op.kind, count: op.count });
  }
  return runs;
}

/**
 * One line of a side as the patch writes it: its op, its text, a newline,
 * and "%" on a line of its own when the line had no newline. The text is
 * built here, from the side's parts, so only lines the patch shows are
 * ever joined; a line is bare only when it is the side's last and the side
 * does not end in a newline.
 */
function emit(op, side, i) {
  const part = side.parts[i];
  const hasNL = i < side.count - 1 || !side.bare;
  return hasNL ? op + part + '\n' : op + part + '\n%\n';
}

/**
 * makefun-diff's patch of two texts, as one string. The runs cover the whole
 * texts: the common prefix, the middle's script, the common suffix.
 */
function patchOf(oldText, newText) {
  const table = new LineTable();
  const oldSide = table.cut(oldText);
  const newSide = table.cut(newText);
  const aIds = oldSide.ids;
  const bIds = newSide.ids;
  const n = oldSide.count;
  const m = newSide.count;

  let prefix = 0;
  while (prefix < n && prefix < m && aIds[prefix] === bIds[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && aIds[n - 1 - suffix] === bIds[m - 1 - suffix]) suffix++;

  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  runs.push(...middleRuns(aIds.subarray(prefix, n - suffix), bIds.subarray(prefix, m - suffix)));
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // Group the runs into change runs: deletions and insertions between two
  // kept lines, each at its old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DEL) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // Change runs at most 2 * CONTEXT kept lines apart share a hunk.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }

  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(emit('=', oldSide, at));
      for (let i = 0; i < c.dels; i++) out.push(emit('-', oldSide, c.o + i));
      for (let i = 0; i < c.ins; i++) out.push(emit('+', newSide, c.p + i));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(emit('=', oldSide, at));
  }
  return out.join('');
}

/** makefun-diff 1.0.0's answer for one case's input, { old, new }. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('diff: the input is { old, new }, two strings');
  }
  return patchOf(input.old, input.new);
}
