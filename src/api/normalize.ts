/** 与 wenjuan-survey-mcp `api_client` 中题型推断 / 打分子类型规范化逻辑对齐 */

export type JsonObject = Record<string, unknown>;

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

const DISP_TYPE_EN_NAME_MAP: Record<string, string> = {
  dropdown: "QUESTION_TYPE_SINGLE",
  judge: "QUESTION_TYPE_SINGLE",
  mobile: "QUESTION_TYPE_MOBILE",
  email: "QUESTION_TYPE_EMAIL",
  nps_score: "QUESTION_TYPE_SCORE",
  scale: "QUESTION_TYPE_SCORE",
  date: "QUESTION_TYPE_DATE",
  time: "QUESTION_TYPE_DATE",
  upload_file: "QUESTION_TYPE_UPLOAD",
  image_upload: "QUESTION_TYPE_IMAGE_UPLOAD",
  address: "QUESTION_TYPE_ADDRESS",
  signature: "QUESTION_TYPE_SIGNATURE",
  page_break: "QUESTION_TYPE_SPLIT_PAGE",
  cascader: "QUESTION_TYPE_CASCADE",
};

const CONTENT_TYPE_EN_NAME_MAP: Record<string, string> = {
  sex: "QUESTION_TYPE_SEX",
  id_card: "QUESTION_TYPE_ID_CARD",
};

const EN_NAME_TO_QUESTION_TYPE: Record<string, number> = {
  QUESTION_TYPE_SINGLE: 2,
  QUESTION_TYPE_MULTIPLE: 3,
  QUESTION_TYPE_MATRIX_SINGLE: 4,
  QUESTION_TYPE_MATRIX_MULTIPLE: 5,
  QUESTION_TYPE_BLANK: 6,
  QUESTION_TYPE_MATRIX_SCORE: 7,
  QUESTION_TYPE_ADDRESS: 8,
  QUESTION_TYPE_CASCADE: 8,
  QUESTION_TYPE_CLASSIFY: 9,
  QUESTION_TYPE_SCORE: 50,
  QUESTION_TYPE_SORT: 60,
  QUESTION_TYPE_MATRIX_BLANK: 100,
  QUESTION_TYPE_MULTIPLE_BLANK: 95,
  QUESTION_TYPE_UPLOAD: 95,
  QUESTION_TYPE_IMAGE_UPLOAD: 95,
  QUESTION_TYPE_SIGNATURE: 95,
  QUESTION_TYPE_SEX: 2,
  QUESTION_TYPE_MOBILE: 6,
  QUESTION_TYPE_EMAIL: 6,
  QUESTION_TYPE_DATE: 6,
  QUESTION_TYPE_NAME: 6,
  QUESTION_TYPE_ID_CARD: 6,
  QUESTION_TYPE_DESC: 6,
  QUESTION_TYPE_SPLIT_PAGE: 6,
};

const EVALUATION_SCORE_DISPLAY_KNOWN = new Set(["star", "circle", "slider", "emoji", "number"]);
const EVALUATION_SCORE_DISPLAY_CONFUSED = new Set(["on", "off", "yes", "no", "true", "false", "0", "1"]);

export function guessQuestionEnName(question: JsonObject, trustClientEnName: boolean): string {
  if (trustClientEnName) {
    const clientEn = String(question.en_name ?? "").trim();
    if (clientEn) return clientEn;
  }
  const customAttr = question.custom_attr;
  if (customAttr && typeof customAttr === "object") {
    const ca = customAttr as JsonObject;
    const dispType = String(ca.disp_type ?? "").trim().toLowerCase();
    const mappedByDisp = DISP_TYPE_EN_NAME_MAP[dispType];
    if (mappedByDisp) return mappedByDisp;
    const contentType = String(ca.content_type ?? "").trim().toLowerCase();
    const mappedByContent = CONTENT_TYPE_EN_NAME_MAP[contentType];
    if (mappedByContent) return mappedByContent;
  }
  let qt = question.question_type;
  if (typeof qt === "string" && qt.trim().match(/^\d+$/)) qt = Number.parseInt(qt.trim(), 10);
  if (typeof qt === "number" && Number.isInteger(qt)) {
    const mapped = QUESTION_TYPE_EN_NAME_MAP[qt];
    if (mapped) return mapped;
  }
  const optionList = question.option_list;
  if (Array.isArray(optionList) && optionList.length > 1) return "QUESTION_TYPE_SINGLE";
  return "QUESTION_TYPE_BLANK";
}

export function inferQuestionType(question: JsonObject): number {
  let qt: unknown = question.question_type;
  if (typeof qt === "number" && Number.isInteger(qt)) return qt;
  if (typeof qt === "number" && !Number.isInteger(qt) && Number.isFinite(qt)) return Math.trunc(qt);
  if (typeof qt === "string") {
    const s = qt.trim();
    if (/^\d+$/.test(s)) return Number.parseInt(s, 10);
  }
  const en = String(question.en_name ?? "").trim();
  if (en in EN_NAME_TO_QUESTION_TYPE) return EN_NAME_TO_QUESTION_TYPE[en]!;
  const guessed = guessQuestionEnName(question, false);
  if (guessed in EN_NAME_TO_QUESTION_TYPE) return EN_NAME_TO_QUESTION_TYPE[guessed]!;
  const optionList = question.option_list;
  if (Array.isArray(optionList) && optionList.length > 1) return 2;
  return 6;
}

export function inferQuestionTypeForProjectImport(question: JsonObject): number {
  const en = String(question.en_name ?? "").trim();
  if (en in EN_NAME_TO_QUESTION_TYPE) return EN_NAME_TO_QUESTION_TYPE[en]!;
  return inferQuestionType(question);
}

export function ensureQuestionStructMongoId(struct: JsonObject, questionId: string): void {
  const qid = String(questionId).trim();
  if (!qid) throw new Error("Missing question_id");
  struct._id = { $oid: qid };
}

export function ensureCustomAttrShowSeqOn(question: JsonObject): void {
  let ca = question.custom_attr;
  if (!ca || typeof ca !== "object") {
    question.custom_attr = {};
    ca = question.custom_attr;
  }
  (ca as JsonObject).show_seq = "on";
}

function coerceEvaluationScoreDisplay(ca: JsonObject): void {
  const raw = ca.score_display;
  if (raw === null || raw === undefined) {
    ca.score_display = "star";
    return;
  }
  if (typeof raw === "boolean") {
    ca.score_display = "star";
    return;
  }
  const s = String(raw).trim().toLowerCase();
  if (!s || EVALUATION_SCORE_DISPLAY_CONFUSED.has(s)) {
    ca.score_display = "star";
    return;
  }
  if (EVALUATION_SCORE_DISPLAY_KNOWN.has(s)) {
    ca.score_display = s;
    return;
  }
}

function normalizeEvaluationLabelDataFromStringList(struct: JsonObject, ca: JsonObject): void {
  const ol = struct.option_list;
  if (!Array.isArray(ol)) return;
  let tagOpt: JsonObject | undefined;
  for (const opt of ol) {
    if (opt && typeof opt === "object" && String((opt as JsonObject).title ?? "").trim() === "标签") {
      tagOpt = opt as JsonObject;
      break;
    }
  }
  if (!tagOpt && ol.length >= 2 && ol[1] && typeof ol[1] === "object") tagOpt = ol[1] as JsonObject;
  if (!tagOpt) return;
  let oca: JsonObject;
  if (!tagOpt.custom_attr || typeof tagOpt.custom_attr !== "object" || Array.isArray(tagOpt.custom_attr)) {
    tagOpt.custom_attr = {};
    oca = tagOpt.custom_attr as JsonObject;
  } else {
    oca = tagOpt.custom_attr as JsonObject;
  }
  const ld = oca.label_data;
  if (ld && typeof ld === "object" && !Array.isArray(ld)) return;
  if (!Array.isArray(ld) || ld.length === 0) return;
  if (!ld.every((x) => typeof x === "string")) return;
  let mn = Number.parseInt(String(ca.min_answer_num ?? 1), 10);
  let mx = Number.parseInt(String(ca.max_answer_num ?? 5), 10);
  if (!Number.isFinite(mn) || !Number.isFinite(mx)) {
    mn = 1;
    mx = 5;
  }
  const span = mx - mn + 1;
  if (span <= 0 || ld.length !== span) return;
  const rebuilt: JsonObject = {};
  for (let i = 0; i < ld.length; i++) {
    const text = ld[i];
    const desc = String(text).trim();
    const key = String(mn + i);
    rebuilt[key] = { score_desc: desc, label_list: [] };
  }
  oca.label_data = rebuilt;
}

function normalizeScoreSubtypeQuestion(struct: JsonObject): void {
  let qt: unknown = struct.question_type;
  if (typeof qt === "string" && /^\d+$/.test(qt.trim())) qt = Number.parseInt(qt.trim(), 10);
  if (typeof qt !== "number" || !Number.isInteger(qt) || qt !== 50) return;

  let ca: JsonObject;
  if (!struct.custom_attr || typeof struct.custom_attr !== "object" || Array.isArray(struct.custom_attr)) {
    struct.custom_attr = {};
    ca = struct.custom_attr as JsonObject;
  } else {
    ca = struct.custom_attr as JsonObject;
  }

  let dispRaw = ca.disp_type;
  let disp = dispRaw != null ? String(dispRaw).trim().toLowerCase() : "";

  if (ca.magnitude_scale != null && disp === "scale") {
    delete ca.disp_type;
    disp = "";
  }

  if (disp === "nps_score") {
    if (!("min_answer_num" in ca)) ca.min_answer_num = 0;
    if (!("max_answer_num" in ca)) ca.max_answer_num = 10;
    const ol = struct.option_list;
    if (Array.isArray(ol) && ol.length === 1 && ol[0] && typeof ol[0] === "object") {
      const opt = { ...(ol[0] as JsonObject) };
      const oca = opt.custom_attr as JsonObject | undefined;
      if (oca && typeof oca === "object" && !Array.isArray(oca)) {
        const keys = ["min_score", "max_score", "min_desc", "max_desc"];
        if (keys.some((k) => k in oca)) {
          struct.option_list = [{ title: "选项1", is_open: false, custom_attr: {} }];
        }
      }
    }
    return;
  }

  if (disp === "evaluation") {
    if (ca.open_eval == null || String(ca.open_eval).trim() === "") ca.open_eval = "on";
    coerceEvaluationScoreDisplay(ca);
    if (!("min_answer_num" in ca)) ca.min_answer_num = 1;
    if (!("max_answer_num" in ca)) ca.max_answer_num = 5;
    normalizeEvaluationLabelDataFromStringList(struct, ca);
  }
}

export function normalizeQuestionStructForUpstream(questionStruct: JsonObject): JsonObject {
  const out: JsonObject = { ...questionStruct };
  delete out.en_name;
  out.question_type = inferQuestionType(out);
  normalizeScoreSubtypeQuestion(out);
  out.en_name = guessQuestionEnName(out, false);
  return out;
}

export function normalizeQuestionListForCreate(questionList: unknown[]): JsonObject[] {
  const normalized: JsonObject[] = [];
  for (let idx = 0; idx < questionList.length; idx++) {
    const item = questionList[idx];
    if (!item || typeof item !== "object") throw new Error(`question_list[${idx}] must be an object`);
    const question: JsonObject = { ...(item as JsonObject) };
    question.en_name = guessQuestionEnName(question, true);
    question.question_type = inferQuestionTypeForProjectImport(question);
    ensureCustomAttrShowSeqOn(question);
    normalized.push(question);
  }
  return normalized;
}

export const PROJECT_TYPE_MAP: Record<string, { type_id: string; p_type: number | null }> = {
  survey: { type_id: "51dd234e9b9fbe6646bf4dcc", p_type: null },
  form: { type_id: "536b5a38f7405b4d51ca75c6", p_type: 1 },
  vote: { type_id: "5c0651e0a320fc9d0bb6aefb", p_type: null },
  assess: { type_id: "54b638e0f7405b3dc0db45fb", p_type: 2 },
};
