import type { JsonObject } from "./survey-api.js";

/** 与上游 `question_type` 整型对应的逻辑题型名（展示用） */
const QUESTION_TYPE_EN_NAME_MAP: Record<number, string> = {
  2: "QUESTION_TYPE_SINGLE",
  3: "QUESTION_TYPE_MULTIPLE",
  4: "QUESTION_TYPE_MATRIX_SINGLE",
  5: "QUESTION_TYPE_MATRIX_MULTIPLE",
  6: "QUESTION_TYPE_BLANK",
  7: "QUESTION_TYPE_MATRIX_SCORE",
  8: "QUESTION_TYPE_ADDRESS",
  9: "QUESTION_TYPE_CLASSIFY",
  50: "QUESTION_TYPE_SCORE",
  60: "QUESTION_TYPE_SORT",
  95: "QUESTION_TYPE_UPLOAD",
  100: "QUESTION_TYPE_MATRIX_BLANK",
};

const PTYPE_ZH: Record<string, string> = {
  survey: "问卷",
  vote: "投票",
  form: "表单",
  assess: "测评",
};

/** `en_name` / 逻辑题型 → 中文展示（与问卷网常用叫法对齐） */
const EN_NAME_TO_ZH: Record<string, string> = {
  QUESTION_TYPE_SINGLE: "单选题",
  QUESTION_TYPE_MULTIPLE: "多选题",
  QUESTION_TYPE_MATRIX_SINGLE: "矩阵单选题",
  QUESTION_TYPE_MATRIX_MULTIPLE: "矩阵多选题",
  QUESTION_TYPE_BLANK: "填空题",
  QUESTION_TYPE_MATRIX_SCORE: "矩阵量表题",
  QUESTION_TYPE_ADDRESS: "地址题",
  QUESTION_TYPE_CASCADE: "级联题",
  QUESTION_TYPE_CLASSIFY: "分类题",
  QUESTION_TYPE_SCORE: "打分题",
  QUESTION_TYPE_SORT: "排序题",
  QUESTION_TYPE_MATRIX_BLANK: "矩阵填空题",
  QUESTION_TYPE_MULTIPLE_BLANK: "多项填空题",
  QUESTION_TYPE_UPLOAD: "文件上传题",
  QUESTION_TYPE_IMAGE_UPLOAD: "图片上传题",
  QUESTION_TYPE_SIGNATURE: "签名题",
  QUESTION_TYPE_SEX: "性别",
  QUESTION_TYPE_MOBILE: "手机号",
  QUESTION_TYPE_EMAIL: "邮箱",
  QUESTION_TYPE_DATE: "日期/时间",
  QUESTION_TYPE_NAME: "姓名",
  QUESTION_TYPE_ID_CARD: "身份证",
  QUESTION_TYPE_DESC: "描述说明",
  QUESTION_TYPE_SPLIT_PAGE: "分页",
};

const QUESTION_TYPE_NUM_TO_ZH: Record<number, string> = {
  2: "单选题",
  3: "多选题",
  4: "矩阵单选题",
  5: "矩阵多选题",
  6: "填空题",
  7: "矩阵量表题",
  8: "地址题",
  9: "分类题",
  50: "打分题",
  60: "排序题",
  95: "附件类题",
  100: "矩阵填空题",
};

function parseQuestionType(q: JsonObject): number | undefined {
  const qt = q.question_type;
  if (typeof qt === "number" && Number.isInteger(qt)) return qt;
  if (typeof qt === "string" && /^\d+$/.test(qt.trim())) return Number.parseInt(qt.trim(), 10);
  return undefined;
}

/** 题型 50 下按 `disp_type` 细分为中文 */
function scoreTypeChinese(q: JsonObject): string | undefined {
  const n = parseQuestionType(q);
  if (n !== 50) return undefined;
  const ca = q.custom_attr;
  if (!ca || typeof ca !== "object") return "打分题";
  const c = ca as JsonObject;
  const dt = String(c.disp_type ?? "").trim().toLowerCase();
  if (dt === "nps_score") return "NPS";
  if (dt === "evaluation") return "评价题";
  if (dt === "scale") return "量表题";
  return "打分题";
}

function resolveEnNameKey(q: JsonObject): string {
  const en = String(q.en_name ?? "").trim();
  if (en) return en;
  const n = parseQuestionType(q);
  if (n !== undefined && QUESTION_TYPE_EN_NAME_MAP[n]) return QUESTION_TYPE_EN_NAME_MAP[n]!;
  return "";
}

function formatQuestionType(q: JsonObject): string {
  const scoreZh = scoreTypeChinese(q);
  if (scoreZh) return scoreZh;

  const key = resolveEnNameKey(q);
  if (key && EN_NAME_TO_ZH[key]) return EN_NAME_TO_ZH[key]!;

  const n = parseQuestionType(q);
  if (n !== undefined && QUESTION_TYPE_NUM_TO_ZH[n]) return QUESTION_TYPE_NUM_TO_ZH[n]!;

  if (key) return key;
  return String(q.question_type ?? "");
}

function collectOptionTitles(q: JsonObject): string[] {
  const titles: string[] = [];
  const ol = q.option_list;
  if (Array.isArray(ol)) {
    for (const opt of ol) {
      if (opt && typeof opt === "object") {
        titles.push(String((opt as JsonObject).title ?? "").trim());
      }
    }
  }
  const mrl = q.matrixrow_list;
  if (Array.isArray(mrl)) {
    for (const row of mrl) {
      if (row && typeof row === "object") {
        titles.push(String((row as JsonObject).title ?? "").trim());
      }
    }
  }
  return titles.filter((t) => t.length > 0);
}

function formatSurveyType(struct: JsonObject): string {
  const code = String(struct.ptype_enname ?? struct.ptype ?? "").trim().toLowerCase();
  if (code && PTYPE_ZH[code]) return `${PTYPE_ZH[code]}（${code}）`;
  if (code) return code;
  if (struct.p_type !== undefined && struct.p_type !== null) return String(struct.p_type);
  if (struct.scene_type !== undefined && struct.scene_type !== null) return String(struct.scene_type);
  return "";
}

/** 上游分页对象上可能出现的名称字段（用于摘要展示） */
function pageTitle(page: JsonObject): string {
  for (const key of ["title", "page_title", "name", "page_name"] as const) {
    const v = page[key];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return "";
}

function summarizeQuestionsOnPage(qlist: unknown[]): JsonObject[] {
  const 题目: JsonObject[] = [];
  for (const item of qlist) {
    if (!item || typeof item !== "object") continue;
    const q = item as JsonObject;
    题目.push({
      题目标题: String(q.title ?? ""),
      题型: formatQuestionType(q),
      选项标题: collectOptionTitles(q),
    });
  }
  return 题目;
}

/**
 * `wjw project detail`：从 `fetchProjectStructure` 原始数据中只抽取常用展示字段；
 * 题目按 `questionpage_list` 的实际分页输出（与编辑端分页一致）。
 */
export function summarizeProjectDetail(struct: JsonObject): JsonObject {
  const 分页: JsonObject[] = [];
  const pages = struct.questionpage_list;
  if (Array.isArray(pages)) {
    let 页码 = 0;
    for (const page of pages) {
      if (!page || typeof page !== "object") continue;
      页码 += 1;
      const p = page as JsonObject;
      const qlist = Array.isArray(p.question_list) ? p.question_list : [];
      const row: JsonObject = {
        页码,
        题目: summarizeQuestionsOnPage(qlist),
      };
      const pt = pageTitle(p);
      if (pt) row.分页标题 = pt;
      分页.push(row);
    }
  }

  return {
    项目标题: String(struct.title ?? ""),
    欢迎语: String(struct.begin_desc ?? ""),
    结束语: String(struct.end_desc ?? ""),
    问卷类型: formatSurveyType(struct),
    分页,
  };
}
