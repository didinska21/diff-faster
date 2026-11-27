// Dependency-free implementation of makefun-diff 1.0.0.

const FORMAT = 'makefun-diff/1';
const CONTEXT = 3;
const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

function internPart(part, ids) {
  let partId = ids.get(part);
  if (partId === undefined) {
    partId = ids.size;
    ids.set(part, partId);
  }
  return partId;
}

// Split at \n without constructing strings that include the separator. The
// returned parts are the strings used for output, and the ids include the
// newline bit as part of line identity.
function tokenize(text, interned) {
  const pieces = text.split('\n');
  const last = pieces.length - 1;
  const lineCount = last + (pieces[last] === '' ? 0 : 1);
  const parts = new Array(lineCount);
  const ids = new Int32Array(lineCount);

  let line = 0;
  for (let i = 0; i < last; i++) {
    const part = pieces[i];
    parts[line] = part;
    ids[line] = internPart(part, interned) * 2 + 1;
    line++;
  }
  if (pieces[last] !== '') {
    const part = pieces[last];
    parts[line] = part;
    ids[line] = internPart(part, interned) * 2;
  }
  return { parts, ids };
}

function pushRun(kinds, counts, kind, count) {
  if (count === 0) return;
  const last = kinds.length - 1;
  if (last >= 0 && kinds[last] === kind) counts[last] += count;
  else {
    kinds.push(kind);
    counts.push(count);
  }
}

// Forward Myers search. Every saved V_d contains oldPos + 2, with zero for
// an unreachable diagonal. This retains exactly the information needed to
// replay the forward choices without retaining path objects.
//
// The id arrays carry a sentinel past their end (-1 for old, -2 for new, both
// distinct from every real id >= 0 and from each other), so the snake loop
// needs no bounds checks: it can only stop at or before the end, never past
// it. The two edge diagonals (k = -d, k = d) have a single candidate each and
// are handled outside the interior loop, so the interior loop does no array
// bounds checks either.
function editRuns(oldIds, newIds) {
  const oldLen = oldIds.length;
  const newLen = newIds.length;
  const a = new Int32Array(oldLen + 1);
  a.set(oldIds);
  a[oldLen] = -1;
  const b = new Int32Array(newLen + 1);
  b.set(newIds);
  b[newLen] = -2;
  const snapshots = [];

  let x = -1;
  let y = -1;
  while (a[x + 1] === b[y + 1]) {
    x++;
    y++;
  }
  let previous = new Int32Array(1);
  previous[0] = x + 2;
  snapshots.push(previous);
  if (x + 1 >= oldLen && y + 1 >= newLen) {
    const kinds = [];
    const counts = [];
    pushRun(kinds, counts, KEEP, x + 1);
    return { kinds, counts };
  }

  let winningD = 0;
  let winningK = 0;
  let winningX = x;
  let found = false;

  for (let d = 1; d <= oldLen + newLen && !found; d++) {
    const width = d * 2 + 1;
    const current = new Int32Array(width);
    // Edge diagonal k = -d: only the insertion candidate (from V_{d-1}[-(d-1)]).
    {
      const insSrc = previous[0];
      const insX = insSrc - 2;
      if (insSrc !== 0 && insX + d < newLen) {
        x = insX;
        y = x + d;
        while (a[x + 1] === b[y + 1]) {
          x++;
          y++;
        }
        current[0] = x + 2;
        if (x + 1 >= oldLen && y + 1 >= newLen) {
          winningD = d;
          winningK = -d;
          winningX = x;
          found = true;
        }
      }
    }
    // Interior diagonals k = -d+2 .. d-2: both candidates exist by index.
    for (let idx = 2; idx < width - 2 && !found; idx += 2) {
      const k = idx - d;
      const delSrc = previous[idx - 2];
      const insSrc = previous[idx];
      const delX = delSrc - 2;
      const insX = insSrc - 2;
      const canDelete = delSrc !== 0 && delX + 1 < oldLen;
      const canInsert = insSrc !== 0 && insX - k < newLen;
      if (!canDelete && !canInsert) continue;
      // Deletion wins ties (byDeletion >= byInsertion).
      if (canDelete && (!canInsert || delX + 1 >= insX)) x = delX + 1;
      else x = insX;
      y = x - k;
      while (a[x + 1] === b[y + 1]) {
        x++;
        y++;
      }
      current[idx] = x + 2;
      if (x + 1 >= oldLen && y + 1 >= newLen) {
        winningD = d;
        winningK = k;
        winningX = x;
        found = true;
      }
    }
    // Edge diagonal k = d: only the deletion candidate (from V_{d-1}[d-1]).
    if (!found) {
      const delSrc = previous[width - 3];
      const delX = delSrc - 2;
      if (delSrc !== 0 && delX + 1 < oldLen) {
        x = delX + 1;
        y = x - d;
        while (a[x + 1] === b[y + 1]) {
          x++;
          y++;
        }
        current[width - 1] = x + 2;
        if (x + 1 >= oldLen && y + 1 >= newLen) {
          winningD = d;
          winningK = d;
          winningX = x;
          found = true;
        }
      }
    }
    snapshots.push(current);
    previous = current;
  }

  if (!found) throw new Error('makefun-diff: the search ended without reaching both ends');

  // Replay the exact deletion/insertion choice backwards. The current x is
  // after the diagonal snake; the selected predecessor gives the x before
  // the edit, so their difference is the kept run to record.
  const reverseKinds = [];
  const reverseCounts = [];
  x = winningX;
  let k = winningK;
  for (let d = winningD; d > 0; d--) {
    const prior = snapshots[d - 1];
    const index = k + d;
    const deletionSource = index >= 2 ? prior[index - 2] : 0;
    const insertionSource = index < prior.length ? prior[index] : 0;
    const deletionX = deletionSource - 2;
    const insertionX = insertionSource - 2;
    const canDelete = deletionSource !== 0 && deletionX + 1 < oldLen;
    const canInsert = insertionSource !== 0 && insertionX - k < newLen;
    const byDeletion = canDelete ? deletionX + 1 : -2;
    const byInsertion = canInsert ? insertionX : -2;

    if (byDeletion >= byInsertion) {
      pushRun(reverseKinds, reverseCounts, KEEP, x - (deletionX + 1));
      pushRun(reverseKinds, reverseCounts, DELETE, 1);
      x = deletionX;
      k--;
    } else {
      pushRun(reverseKinds, reverseCounts, KEEP, x - insertionX);
      pushRun(reverseKinds, reverseCounts, INSERT, 1);
      x = insertionX;
      k++;
    }
  }
  pushRun(reverseKinds, reverseCounts, KEEP, x + 1);

  const kinds = [];
  const counts = [];
  for (let i = reverseKinds.length - 1; i >= 0; i--) {
    pushRun(kinds, counts, reverseKinds[i], reverseCounts[i]);
  }
  return { kinds, counts };
}

function written(output, op, part, id) {
  output.push(op, part);
  if ((id & 1) !== 0) output.push('\n');
  else output.push('\n%\n');
}

function makePatch(oldText, newText) {
  const interned = new Map();
  const oldTokenized = tokenize(oldText, interned);
  const newTokenized = tokenize(newText, interned);
  const oldParts = oldTokenized.parts;
  const newParts = newTokenized.parts;
  const oldIds = oldTokenized.ids;
  const newIds = newTokenized.ids;
  const oldLen = oldIds.length;
  const newLen = newIds.length;

  let prefix = 0;
  while (prefix < oldLen && prefix < newLen && oldIds[prefix] === newIds[prefix]) prefix++;
  let suffix = 0;
  while (suffix < oldLen - prefix && suffix < newLen - prefix && oldIds[oldLen - 1 - suffix] === newIds[newLen - 1 - suffix]) suffix++;

  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  const middle = editRuns(oldIds.subarray(prefix, oldLen - suffix), newIds.subarray(prefix, newLen - suffix));
  for (let i = 0; i < middle.kinds.length; i++) runs.push({ kind: middle.kinds[i], count: middle.counts[i] });
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  const changes = [];
  let oldAt = 0;
  let newAt = 0;
  let deleted = 0;
  let inserted = 0;
  for (let i = 0; i < runs.length; i++) {
    const run = runs[i];
    if (run.kind === KEEP) {
      oldAt += run.count;
      newAt += run.count;
      continue;
    }
    let change = changes.length === 0 ? undefined : changes[changes.length - 1];
    if (change === undefined || change.o + change.dels !== oldAt || change.p + change.ins !== newAt) {
      change = { o: oldAt, p: newAt, dels: 0, ins: 0 };
      changes.push(change);
    }
    if (run.kind === DELETE) {
      change.dels += run.count;
      oldAt += run.count;
      deleted += run.count;
    } else {
      change.ins += run.count;
      newAt += run.count;
      inserted += run.count;
    }
  }

  const hunks = [];
  for (let i = 0; i < changes.length; i++) {
    const change = changes[i];
    const hunk = hunks.length === 0 ? undefined : hunks[hunks.length - 1];
    const previous = hunk === undefined ? undefined : hunk[hunk.length - 1];
    if (previous !== undefined && change.o - (previous.o + previous.dels) <= 2 * CONTEXT) hunk.push(change);
    else hunks.push([change]);
  }

  const output = [`${FORMAT} old=${oldLen} new=${newLen} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (let h = 0; h < hunks.length; h++) {
    const hunk = hunks[h];
    const first = hunk[0];
    const last = hunk[hunk.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, oldLen - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    output.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);

    let at = oldStart;
    for (let c = 0; c < hunk.length; c++) {
      const change = hunk[c];
      for (; at < change.o; at++) written(output, '=', oldParts[at], oldIds[at]);
      for (let i = 0; i < change.dels; i++) {
        const line = change.o + i;
        written(output, '-', oldParts[line], oldIds[line]);
      }
      for (let i = 0; i < change.ins; i++) {
        const line = change.p + i;
        written(output, '+', newParts[line], newIds[line]);
      }
      at = change.o + change.dels;
    }
    for (; at < oldEnd; at++) written(output, '=', oldParts[at], oldIds[at]);
  }
  return output.join('');
}

export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  return makePatch(input.old, input.new);
}
