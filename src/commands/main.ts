import { loadConfig, getApiKey } from "../config.js";
import { saveApiKey, getApiKeyFilePath, clearStoredApiKey } from "../credentials-store.js";
import { VERSION } from "../version.js";
import { parseCliArgs, flagString, flagBool, flagInt } from "../argv.js";
import * as surveyApi from "../api/survey-api.js";
import type { ApiContext, JsonObject } from "../api/survey-api.js";
import { summarizeProjectDetail } from "../api/project-detail.js";
import { readJsonFromFlagOrStdin, readMaybeFile, parseJson } from "../io/readInput.js";

function outJson(data: unknown): void {
  console.log(JSON.stringify(data, null, 2));
}

function printHelp(): void {
  console.log(`问卷网 CLI (wjw-cli) v${VERSION}
https://www.wenjuan.com/

用法:
  wjw <分组> <子命令> [选项]
  wjw help | --help                    （全文说明）
  wjw <分组> <子命令> --help           （仅该子命令说明，如 wjw project list --help）
  wjw version | -v

令牌（唯一保存与读取方式）:
  wjw init --api-key <问卷网服务访问令牌>
  保存至 ~/.wjw-cli/api_key（仅本机当前用户）；其它命令均从该文件读取。
  wjw clear api-key
  删除上述本地令牌文件（未保存过则无操作）。
  令牌获取：https://www.wenjuan.com/member/common/mcp/

对应问卷网 API:

  wjw project list [--keyword <k>] [--page <n>] [--ptype <类型>]
               类型: survey|form|assess|satisfaction|vote|appraise|pay
               （appraise 即 360 评估场景；pay 为在线收款）
  wjw project create --title <t> --ptype survey|vote|form|assess --questions @path.json [--no-auto-publish] [--max-poll-times <n>]
               （--questions = question_list JSON 数组；结构见 create --help 与仓库 references/）
  wjw project structure --project-id <id> [--questionpage-id <id>] [--question-id <id>] [--option-id <id>]
               （默认完整 data；带筛选时根对象即片段：仅页=该页；仅题=该题；含 --option-id=该选项行，与上游 option_list 单项一致）
  wjw project detail --project-id <id>      （标题/欢迎语/结束语/类型；题目按分页摘要）
  wjw project update --project-id <id> [--title <t>] [--begin-desc <x>] [--end-desc <x>]
  wjw project publish --project-id <id> --action publish|stop

  wjw report get --project-id <id>
  wjw report overview-stats --project-id <id>
  wjw report export-data --project-id <id> [--timeout-seconds <n>] [--poll-interval-seconds <n>]

  wjw question create --project-id <id> --questionpage-id <id> --struct @q.json [--index <n>]
               （--struct 请对照 wjw project structure 里的题目字段布局自行编写，勿照搬线上 _id）
  wjw question update --project-id <id> --questionpage-id <id> --question-id <id> --struct @q.json
               （可先 wjw project structure 取该题 JSON 再改后提交）
  wjw question delete --project-id <id> --question-id <id>

JSON 参数可使用 @文件路径 从本机读取；也可通过管道传入 stdin。
`);
}

function wantsHelp(flags: Record<string, string | boolean>): boolean {
  return flags.help === true;
}

function printInitCommandHelp(): void {
  console.log(`wjw init — 保存问卷网服务访问令牌

用法:
  wjw init --api-key <问卷网服务访问令牌>

说明:
  写入 ~/.wjw-cli/api_key；其它命令从该文件读取令牌。
  获取令牌: https://www.wenjuan.com/member/common/mcp/
`);
}

function printClearApiKeyCommandHelp(): void {
  console.log(`wjw clear api-key — 删除本机保存的问卷网服务访问令牌

用法:
  wjw clear api-key

说明:
  删除 ~/.wjw-cli/api_key（若不存在则提示未发现）。
  之后需重新执行 wjw init --api-key <令牌> 才能调用需鉴权的命令。
`);
}

function printClearCommandHelp(sub: string | undefined): void {
  if (sub === "api-key" || sub === "api_key") {
    printClearApiKeyCommandHelp();
    return;
  }
  console.log(`wjw clear — 清理本机 CLI 相关数据

子命令:
  api-key   删除 ~/.wjw-cli/api_key 中保存的问卷网服务访问令牌

查看子命令说明:
  wjw clear api-key --help
`);
}

function printProjectCommandHelp(sub: string | undefined): void {
  if (sub === "list") {
    console.log(`wjw project list — 分页拉取项目列表

用法:
  wjw project list [--keyword <关键词>] [--page <页码>] [--ptype <类型>]

选项:
  --keyword   按标题等关键词筛选（可选）
  --page      页码，从 1 开始，默认 1
  --ptype     项目类型筛选（可选），取值:
              survey | form | assess | satisfaction | vote | appraise | pay
              appraise 即 360 评估场景；pay 为在线收款

输出: JSON（上游 list 结构）。
`);
    return;
  }
  if (sub === "create") {
    console.log(`wjw project create — 创建项目（问卷/投票/表单/测评）

用法:
  wjw project create --title <标题> --ptype survey|vote|form|assess \\
    --questions @path.json [--no-auto-publish] [--max-poll-times <n>]

必选:
  --title       项目标题
  --ptype       survey | vote | form | assess
  --questions   题目列表：合法 JSON 且根类型为「数组」；可用 @文件 或管道 stdin

如何查看 question_list 结构:
  1) 读文档：在 wjw-cli 安装/克隆根目录打开
     references/project_json_structure_guide.md
     （从「三、题目通用结构」与各题型章节查字段与示例；文末有题型速查表。）
     npm 全局安装时一般在 <全局 node_modules>/wjw-cli/references/ 下同文件名。
  2) 对照线上真实题目：wjw project structure --project-id <已有项目id>
     返回里找 questionpage_list → 每页的 question_list → 将各页题目按顺序拼成
     一条 JSON 数组，即与 --questions 所需格式一致（可再按文档删多余字段）。
  3) 本帮助下方有「最小单选题」数组示例。

可选:
  --project-extras / --project_extras  额外项目字段 JSON 文件
  --no-auto-publish                    创建后不自动发布
  --auto-publish                       默认 true；与上一项二选一语义
  --max-poll-times                     轮询状态次数上限，默认 30

path.json（question_list）结构说明:
  · 每道题对象与问卷网 project_json.question_list[] 单项一致；--questions 文件根为「仅题目数组」。
  · 各题型规则与示例见：references/project_json_structure_guide.md（wjw-cli 精简版，仅保留题目/题型相关章节；
    项目级整包说明需对照 wenjuan-survey 原版或 CLI 组装逻辑）。references/README.md 为目录说明。
  · 根必须是数组 [ {...}, {...} ]，每项一道题（对象）。
  · 推荐显式写 en_name（QUESTION_TYPE_SINGLE / MULTIPLE / BLANK / MATRIX_* / SCORE 等）；
    省略时 CLI 会尽力推断，易与预期不符。勿用手写 question_type 代替类型表达。
  · 常用字段：title；单选/多选等 option_list；矩阵 matrixrow_list / matrixcolumn_list；
    填空/个人信息等 custom_attr（如 content_type）；打分族见已拷贝指南中 QUESTION_TYPE_SCORE / disp_type 章节。
  · 与 wjw question create --struct 不同：本命令是「多道题数组」+ 创建项目导入接口；单题编辑见 create_question。

最小单选题示例（单文件内容即下列数组）:
  [
    {
      "title": "第一题",
      "en_name": "QUESTION_TYPE_SINGLE",
      "option_list": [
        { "title": "选项甲", "is_open": false, "custom_attr": {} },
        { "title": "选项乙", "is_open": false, "custom_attr": {} }
      ],
      "custom_attr": { "show_seq": "on" }
    }
  ]

输出: JSON（含 project_id、short_id 等；默认自动发布时可含 publish_result）。
`);
    return;
  }
  if (sub === "structure") {
    console.log(`wjw project structure — 获取项目完整编辑结构

用法:
  wjw project structure --project-id <id> \\
    [--questionpage-id <id>] [--question-id <id>] [--option-id <id>]

说明:
  默认返回完整上游 data。
  若指定 questionpage / question / option 之一或多个，则在本地从完整结构中裁剪：
  仅 questionpage-id：根 JSON 为该分页对象（含 question_list）。
  仅 question-id：根 JSON 为该题目对象。
  带 option-id：根 JSON 为该选项行（含 _id.$oid、cid、question_id、title、custom_attr 等，与上游一致）；可与 question-id 同用以限定所属题。

输出: JSON。
`);
    return;
  }
  if (sub === "detail") {
    console.log(`wjw project detail — 项目可读摘要（非完整结构）

用法:
  wjw project detail --project-id <id>

输出: JSON（标题、欢迎语、结束语、问卷类型、按分页汇总的题目摘要）。
`);
    return;
  }
  if (sub === "update") {
    console.log(`wjw project update — 更新标题或起止说明

用法:
  wjw project update --project-id <id> \\
    [--title <t>] [--begin-desc <x>] [--end-desc <x>]

至少提供 title / begin_desc / end_desc 之一（参数名可用下划线形式）。

输出: JSON。
`);
    return;
  }
  if (sub === "publish") {
    console.log(`wjw project publish — 发布或停止收集

用法:
  wjw project publish --project-id <id> --action publish|stop

输出: JSON。
`);
    return;
  }
  console.log(`wjw project — 项目相关子命令

用法:
  wjw project list ...
  wjw project create ...
  wjw project structure ...
  wjw project detail ...
  wjw project update ...
  wjw project publish ...

查看某一子命令的说明:
  wjw project <子命令> --help

示例: wjw project list --help
`);
}

function printReportCommandHelp(sub: string | undefined): void {
  if (sub === "get") {
    console.log(`wjw report get — 报表入口信息（本地拼接 URL 等）

用法:
  wjw report get --project-id <id>
`);
    return;
  }
  if (sub === "overview-stats" || sub === "overview_stats") {
    console.log(`wjw report overview-stats — 概览统计

用法:
  wjw report overview-stats --project-id <id>
`);
    return;
  }
  if (sub === "export-data" || sub === "export_data") {
    console.log(`wjw report export-data — 导出答题数据（异步轮询）

用法:
  wjw report export-data --project-id <id> \\
    [--timeout-seconds <n>] [--poll-interval-seconds <n>]

可选:
  --timeout-seconds           默认 120
  --poll-interval-seconds     默认 5
`);
    return;
  }
  console.log(`wjw report — 报表与导出

子命令: get | overview-stats | export-data
查看示例: wjw report get --help
`);
}

function printQuestionCommandHelp(sub: string | undefined): void {
  if (sub === "create") {
    console.log(`wjw question create — 新增题目

用法:
  wjw question create --project-id <id> --questionpage-id <id> \\
    --struct @q.json [--index <n>]

必选:
  --struct   单题结构 JSON（@ 文件），对应上游 create_question 的 question_struct

题目结构从哪来（新建 = 只参考结构，不是提交拉下来的整题）:
  · 建议：wjw project structure --project-id <id>，在 questionpage_list[].question_list[] 中
    对照同类型题的字段名、option_list / matrixrow_list 等嵌套方式，自行编写新的 question_struct；
    新建题的 _id 由服务端生成，勿把线上已有题的 _id 写进 --struct。
  · 亦可：wjw project structure ... --question-id <题id> 查看单题 JSON，仅作版式与字段参考。
  · 字段细则见 references/project_json_structure_guide.md（与 question_create 路径一致）。

可选:
  --index    插入位置，默认 0
`);
    return;
  }
  if (sub === "update") {
    console.log(`wjw question update — 更新题目

用法:
  wjw question update --project-id <id> --questionpage-id <id> \\
    --question-id <id> --struct @q.json

题目结构从哪来:
  · 推荐：wjw project structure --project-id <id> --question-id <题id>
    得到该题完整 JSON，在本地改标题/选项/custom_attr 等后写入 @q.json 再提交；
    保持与线上一致的 _id、questionpage_id 等（CLI 会按参数补全部分字段）。
  · 或从 structure 全量里定位该题后复制编辑，同上。

`);
    return;
  }
  if (sub === "delete") {
    console.log(`wjw question delete — 删除题目

用法:
  wjw question delete --project-id <id> --question-id <id>
`);
    return;
  }
  console.log(`wjw question — 题目编辑

子命令: create | update | delete
新建：--struct 对照 project structure 中题目结构自行编写；更新：可先 structure 取该题再改。见各子命令 --help。
查看示例: wjw question create --help
`);
}

function ctxFromEnv(): ApiContext {
  return { cfg: loadConfig(), userTempToken: getApiKey() };
}

export async function runMain(argv: string[]): Promise<void> {
  const { positional, flags } = parseCliArgs(argv.slice(2));
  const cmd = positional[0] ?? "help";
  const sub = positional[1];
  const helpFlag = wantsHelp(flags);

  if (cmd === "help" || cmd === "-h" || cmd === "--help") {
    printHelp();
    return;
  }
  if (cmd === "version" || cmd === "-v" || cmd === "--version") {
    console.log(VERSION);
    return;
  }

  try {
    if (helpFlag && cmd === "init") {
      printInitCommandHelp();
      return;
    }
    if (helpFlag && cmd === "clear") {
      printClearCommandHelp(sub);
      return;
    }
    if (cmd === "init") {
      const key = flagString(flags, "api-key") ?? flagString(flags, "api_key");
      if (!key?.trim()) {
        throw new Error(
          "请提供 --api-key <令牌>。令牌获取：https://www.wenjuan.com/member/common/mcp/",
        );
      }
      saveApiKey(key);
      console.log(`已保存问卷网服务访问令牌：${getApiKeyFilePath()}`);
      return;
    }
    if (cmd === "clear") {
      if (sub === "api-key" || sub === "api_key") {
        const path = getApiKeyFilePath();
        if (clearStoredApiKey()) {
          console.log(`已删除本地保存的问卷网服务访问令牌：${path}`);
        } else {
          console.log(`未发现已保存的令牌（${path}）`);
        }
        return;
      }
      throw new Error(`未知 clear 子命令: ${sub ?? ""}。请使用：wjw clear api-key`);
    }

    if (helpFlag && cmd === "project") {
      printProjectCommandHelp(sub);
      return;
    }
    if (helpFlag && cmd === "report") {
      printReportCommandHelp(sub);
      return;
    }
    if (helpFlag && cmd === "question") {
      printQuestionCommandHelp(sub);
      return;
    }
    if (helpFlag) {
      printHelp();
      return;
    }

    const ctx = ctxFromEnv();

    if (cmd === "project") {
      if (sub === "list") {
        const keyword = flagString(flags, "keyword") ?? "";
        const page = flagInt(flags, "page", 1);
        const ptypeRaw = flagString(flags, "ptype")?.trim().toLowerCase();
        let ptype: surveyApi.ProjectListPtype | undefined;
        if (ptypeRaw) {
          const allowed = new Set([
            "survey",
            "form",
            "assess",
            "satisfaction",
            "vote",
            "appraise",
            "pay",
          ]);
          if (!allowed.has(ptypeRaw)) {
            throw new Error(
              "--ptype 只能是 survey、form、assess、satisfaction、vote、appraise（360 评估）或 pay（在线收款）",
            );
          }
          ptype = ptypeRaw as surveyApi.ProjectListPtype;
        }
        outJson(await surveyApi.fetchProjectList(ctx, keyword, page, ptype));
        return;
      }
      if (sub === "create") {
        const title = flagString(flags, "title");
        const ptype = flagString(flags, "ptype");
        const questionsRaw = flagString(flags, "questions");
        if (!title || !ptype) throw new Error("--title 与 --ptype 必填");
        const q = await readJsonFromFlagOrStdin(questionsRaw, "question_list");
        if (!Array.isArray(q)) throw new Error("question_list 必须是 JSON 数组");
        let projectExtras: JsonObject | undefined;
        const extrasRaw = flagString(flags, "project-extras") ?? flagString(flags, "project_extras");
        if (extrasRaw) projectExtras = parseJson(readMaybeFile(extrasRaw), "project_extras") as JsonObject;
        const noAutoPublish = flags["no-auto-publish"] === true;
        const autoPublish = !noAutoPublish && flagBool(flags, "auto-publish", true);
        const maxPollTimes = flagInt(flags, "max-poll-times", 30);
        outJson(
          await surveyApi.createSurvey(ctx, {
            title,
            ptype,
            questionList: q,
            projectExtras,
            autoPublish,
            maxPollTimes,
          }),
        );
        return;
      }
      if (sub === "structure") {
        const projectId = flagString(flags, "project-id") ?? flagString(flags, "project_id");
        if (!projectId) throw new Error("--project-id 必填");
        const structureOpts: surveyApi.FetchProjectStructureOptions = {};
        const qpid = flagString(flags, "questionpage-id") ?? flagString(flags, "questionpage_id");
        const qid = flagString(flags, "question-id") ?? flagString(flags, "question_id");
        const oid = flagString(flags, "option-id") ?? flagString(flags, "option_id");
        if (qpid) structureOpts.questionpageId = qpid;
        if (qid) structureOpts.questionId = qid;
        if (oid) structureOpts.optionId = oid;
        const hasOpts = Object.keys(structureOpts).length > 0;
        outJson(await surveyApi.fetchProjectStructure(ctx, projectId, hasOpts ? structureOpts : undefined));
        return;
      }
      if (sub === "detail") {
        const projectId = flagString(flags, "project-id") ?? flagString(flags, "project_id");
        if (!projectId) throw new Error("--project-id 必填");
        const raw = await surveyApi.fetchProjectStructure(ctx, projectId);
        outJson(summarizeProjectDetail(raw));
        return;
      }
      if (sub === "update") {
        const projectId = flagString(flags, "project-id") ?? flagString(flags, "project_id");
        if (!projectId) throw new Error("--project-id 必填");
        outJson(
          await surveyApi.updateProject(ctx, projectId, {
            title: flagString(flags, "title"),
            begin_desc: flagString(flags, "begin-desc") ?? flagString(flags, "begin_desc"),
            end_desc: flagString(flags, "end-desc") ?? flagString(flags, "end_desc"),
          }),
        );
        return;
      }
      if (sub === "publish") {
        const projectId = flagString(flags, "project-id") ?? flagString(flags, "project_id");
        const action = flagString(flags, "action");
        if (!projectId || !action) throw new Error("--project-id 与 --action publish|stop 必填");
        if (action !== "publish" && action !== "stop") throw new Error("--action 只能是 publish 或 stop");
        outJson(await surveyApi.publishSurvey(ctx, projectId, action));
        return;
      }
      throw new Error(`未知 project 子命令: ${sub ?? ""}`);
    }

    if (cmd === "report") {
      const projectId = flagString(flags, "project-id") ?? flagString(flags, "project_id");
      if (sub === "get") {
        if (!projectId) throw new Error("--project-id 必填");
        outJson(surveyApi.getReport(ctx.cfg, projectId));
        return;
      }
      if (sub === "overview-stats" || sub === "overview_stats") {
        if (!projectId) throw new Error("--project-id 必填");
        outJson(await surveyApi.overviewStats(ctx, projectId));
        return;
      }
      if (sub === "export-data" || sub === "export_data") {
        if (!projectId) throw new Error("--project-id 必填");
        outJson(
          await surveyApi.exportData(ctx, {
            projectId,
            timeoutSeconds: flagInt(flags, "timeout-seconds", 120),
            pollIntervalSeconds: flagInt(flags, "poll-interval-seconds", 5),
          }),
        );
        return;
      }
      throw new Error(`未知 report 子命令: ${sub ?? ""}`);
    }

    if (cmd === "question") {
      const projectId = flagString(flags, "project-id") ?? flagString(flags, "project_id");
      if (sub === "create") {
        const questionpageId = flagString(flags, "questionpage-id") ?? flagString(flags, "questionpage_id");
        const structRaw = flagString(flags, "struct") ?? flagString(flags, "question-struct");
        if (!projectId || !questionpageId) throw new Error("--project-id 与 --questionpage-id 必填");
        const st = await readJsonFromFlagOrStdin(structRaw, "question_struct");
        if (!st || typeof st !== "object" || Array.isArray(st)) throw new Error("question_struct 必须是 JSON 对象");
        const index = flagInt(flags, "index", 0);
        outJson(
          await surveyApi.createQuestion(ctx, {
            projectId,
            questionpageId,
            questionStruct: st as JsonObject,
            index,
          }),
        );
        return;
      }
      if (sub === "update") {
        const questionpageId = flagString(flags, "questionpage-id") ?? flagString(flags, "questionpage_id");
        const questionId = flagString(flags, "question-id") ?? flagString(flags, "question_id");
        const structRaw = flagString(flags, "struct") ?? flagString(flags, "question-struct");
        if (!projectId || !questionpageId || !questionId) throw new Error("--project-id、--questionpage-id、--question-id 必填");
        const st = await readJsonFromFlagOrStdin(structRaw, "question_struct");
        if (!st || typeof st !== "object" || Array.isArray(st)) throw new Error("question_struct 必须是 JSON 对象");
        outJson(
          await surveyApi.updateQuestion(ctx, {
            projectId,
            questionId,
            questionpageId,
            questionStruct: st as JsonObject,
          }),
        );
        return;
      }
      if (sub === "delete") {
        const questionId = flagString(flags, "question-id") ?? flagString(flags, "question_id");
        if (!projectId || !questionId) throw new Error("--project-id 与 --question-id 必填");
        outJson(await surveyApi.deleteQuestion(ctx, projectId, questionId));
        return;
      }
      throw new Error(`未知 question 子命令: ${sub ?? ""}`);
    }

    console.error(`未知命令: ${cmd}`);
    printHelp();
    process.exitCode = 1;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(msg);
    process.exitCode = 1;
  }
}
