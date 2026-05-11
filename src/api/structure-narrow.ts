import type { JsonObject } from "./normalize.js";

/** 与 CLI / `fetchProjectStructure` 第三参一致 */
export type ProjectStructureNarrowOpts = {
  questionpageId?: string;
  questionId?: string;
  optionId?: string;
};

export function narrowOptsHasAny(o: ProjectStructureNarrowOpts): boolean {
  return Boolean(
    o.questionpageId?.trim() || o.questionId?.trim() || o.optionId?.trim(),
  );
}

/** 兼容 HTTP/JSON 里混用 snake_case 的 opts */
export function coerceStructureNarrowOpts(
  o?: ProjectStructureNarrowOpts,
): ProjectStructureNarrowOpts | undefined {
  if (!o) return undefined;
  const bag = o as Record<string, unknown>;
  const str = (x: unknown): string | undefined =>
    typeof x === "string" && x.trim() ? x.trim() : undefined;
  const next: ProjectStructureNarrowOpts = {};
  const qpid = str(o.questionpageId) ?? str(bag.questionpage_id);
  const qid = str(o.questionId) ?? str(bag.question_id);
  const oid = str(o.optionId) ?? str(bag.option_id);
  if (qpid) next.questionpageId = qpid;
  if (qid) next.questionId = qid;
  if (oid) next.optionId = oid;
  return narrowOptsHasAny(next) ? next : undefined;
}

function normalizeId(raw: unknown): string {
  if (raw === null || raw === undefined) return "";
  if (typeof raw === "string") return raw.trim().replace(/^\uFEFF/, "");
  if (typeof raw === "number" && Number.isFinite(raw)) return String(raw);
  if (typeof raw === "object" && raw !== null && "$oid" in raw) {
    const oid = (raw as { $oid: unknown }).$oid;
    if (typeof oid === "string") return oid.trim();
    if (typeof oid === "number" && Number.isFinite(oid)) return String(oid);
  }
  return "";
}

function idEquals(field: unknown, target: string): boolean {
  const nt = target.trim();
  if (!nt) return false;
  const nf = normalizeId(field);
  return nf !== "" && nf === nt;
}

/**
 * 上游 `edit_project` 的 data 可能在嵌套对象里才出现 `questionpage_list`，
 * 在子树中 BFS 找到第一个带该数组的对象作为编辑结构根。
 */
export function resolveEditStructureRoot(d: JsonObject): JsonObject {
  if (Array.isArray(d.questionpage_list)) return d;

  const queue: unknown[] = [d];
  let steps = 0;
  const maxSteps = 8000;
  while (queue.length > 0 && steps++ < maxSteps) {
    const cur = queue.shift();
    if (cur === null || cur === undefined) continue;
    if (typeof cur !== "object") continue;

    if (Array.isArray(cur)) {
      for (const el of cur) queue.push(el);
      continue;
    }

    const j = cur as JsonObject;
    if (Array.isArray(j.questionpage_list)) return j;

    for (const v of Object.values(j)) queue.push(v);
  }

  return d;
}

function unwrapQuestionItem(item: unknown): JsonObject | null {
  if (!item || typeof item !== "object" || Array.isArray(item)) return null;
  const o = item as JsonObject;
  const inner = o.question;
  if (inner && typeof inner === "object" && !Array.isArray(inner)) return inner as JsonObject;
  return o;
}

function matchesQuestionpage(page: JsonObject, target: string): boolean {
  for (const k of ["_id", "id", "questionpage_id"] as const) {
    if (idEquals(page[k], target)) return true;
  }
  return false;
}

function matchesQuestion(q: JsonObject, target: string): boolean {
  const keys = [
    "_id",
    "id",
    "question_id",
    "questionId",
    "custom_q_id",
    "q_id",
    "cid",
  ] as const;
  for (const k of keys) {
    if (idEquals(q[k], target)) return true;
  }
  for (const [k, v] of Object.entries(q)) {
    if (!/_id$/i.test(k) && k !== "id" && !/question.*id$/i.test(k)) continue;
    if (idEquals(v, target)) return true;
  }
  return false;
}

function matchesOption(opt: JsonObject, target: string): boolean {
  const keys = ["_id", "id", "option_id", "optionId", "matrixrow_id", "matrixcol_id", "cid"] as const;
  for (const k of keys) {
    if (idEquals(opt[k], target)) return true;
  }
  for (const [k, v] of Object.entries(opt)) {
    if (!/option.*id$/i.test(k) && !/_id$/i.test(k) && k !== "id") continue;
    if (idEquals(v, target)) return true;
  }
  return false;
}

function iterQuestions(
  struct: JsonObject,
  fn: (page: JsonObject, q: JsonObject) => void,
): void {
  const pages = struct.questionpage_list;
  if (!Array.isArray(pages)) return;
  for (const page of pages) {
    if (!page || typeof page !== "object") continue;
    const p = page as JsonObject;
    const qlist = p.question_list;
    if (!Array.isArray(qlist)) continue;
    for (const item of qlist) {
      const q = unwrapQuestionItem(item);
      if (q) fn(p, q);
    }
  }
}

function findQuestionpage(struct: JsonObject, pageId: string): JsonObject | null {
  const pages = struct.questionpage_list;
  if (!Array.isArray(pages)) return null;
  for (const page of pages) {
    if (!page || typeof page !== "object") continue;
    const p = page as JsonObject;
    if (matchesQuestionpage(p, pageId)) return p;
  }
  return null;
}

function findQuestionWithPage(
  struct: JsonObject,
  questionId: string,
): { page: JsonObject; question: JsonObject } | null {
  let found: { page: JsonObject; question: JsonObject } | null = null;
  iterQuestions(struct, (page, q) => {
    if (found) return;
    if (matchesQuestion(q, questionId)) found = { page, question: q };
  });
  return found;
}

/**
 * 在单题 JSON 子树内查找选项（含矩阵行/列、评价题 label_data 等嵌套），
 * 不把题目根节点自身当作「选项」命中（避免 question_id 与某字段误撞）。
 */
function findOptionDeepInQuestion(rootQuestion: JsonObject, optionId: string): JsonObject | null {
  function walk(node: unknown, depth: number, isQuestionRoot: boolean): JsonObject | null {
    if (depth > 16) return null;
    if (node === null || node === undefined) return null;
    if (Array.isArray(node)) {
      for (const el of node) {
        const h = walk(el, depth + 1, false);
        if (h) return h;
      }
      return null;
    }
    if (typeof node !== "object") return null;
    const o = node as JsonObject;
    if (!isQuestionRoot && matchesOption(o, optionId)) return o;
    for (const v of Object.values(o)) {
      const h = walk(v, depth + 1, false);
      if (h) return h;
    }
    return null;
  }
  return walk(rootQuestion, 0, true);
}

function findOptionInProject(
  struct: JsonObject,
  optionId: string,
): { page: JsonObject; question: JsonObject; option: JsonObject } | null {
  let found: { page: JsonObject; question: JsonObject; option: JsonObject } | null = null;
  iterQuestions(struct, (page, q) => {
    if (found) return;
    const opt = findOptionDeepInQuestion(q, optionId);
    if (opt) found = { page, question: q, option: opt };
  });
  return found;
}

/**
 * 在完整 `edit_project` data 上按 ID 裁剪。
 * 根对象即上游片段、无中文包装键：仅分页 id → 该页对象；仅题目 id → 该题对象；含 option-id → 该选项行对象（与 option_list 中单条结构一致，含 _id / cid / question_id 等）。
 */
export function narrowProjectStructureData(
  struct: JsonObject,
  opts: ProjectStructureNarrowOpts,
): JsonObject {
  const root = resolveEditStructureRoot(struct);

  const pageId = opts.questionpageId?.trim() ?? "";
  const questionId = opts.questionId?.trim() ?? "";
  const optionId = opts.optionId?.trim() ?? "";

  if (optionId) {
    let chain: { page: JsonObject; question: JsonObject; option: JsonObject };
    if (questionId) {
      const hit = findQuestionWithPage(root, questionId);
      if (!hit) throw new Error(`未找到题目：question_id=${questionId}`);
      const opt = findOptionDeepInQuestion(hit.question, optionId);
      if (!opt) {
        throw new Error(`题目 ${questionId} 下未找到选项：option_id=${optionId}（含矩阵/评价等嵌套选项）`);
      }
      chain = { page: hit.page, question: hit.question, option: opt };
    } else {
      const found = findOptionInProject(root, optionId);
      if (!found) throw new Error(`未找到选项：option_id=${optionId}`);
      chain = found;
    }
    if (pageId && !matchesQuestionpage(chain.page, pageId)) {
      throw new Error(
        `选项 ${optionId} 所在分页与 questionpage_id=${pageId} 不一致`,
      );
    }
    return chain.option;
  }

  if (questionId) {
    const hit = findQuestionWithPage(root, questionId);
    if (!hit) throw new Error(`未找到题目：question_id=${questionId}`);
    if (pageId && !matchesQuestionpage(hit.page, pageId)) {
      throw new Error(
        `题目 ${questionId} 不在分页 questionpage_id=${pageId} 上（参数与结构不一致）`,
      );
    }
    return hit.question;
  }

  if (pageId) {
    const page = findQuestionpage(root, pageId);
    if (!page) throw new Error(`未找到分页：questionpage_id=${pageId}`);
    return page;
  }

  return root;
}
