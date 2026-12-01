# Wave 9 (`W9`) `zcode (GLM-5.4)` 独立对抗性审查收敛记录

- **目标分支**：`feature/w9-learning-experience-v3` → `develop`（[PR #43](https://github.com/NOmoreJoke/OntoLearn-Studio/pull/43)）
- **基线提交（`origin/develop`）**：`449a3db0d2bad6ade1d2818f8a682fc417f59766`
- **审查工具与权限**：`universal-agent-orchestrator_orchestrator` MCP (`agent: "zcode"`, `permission: "read-only"`)
- **模型实证记录**：
  - Session ID：`sess_1016f0a2-af40-4b82-a52e-634aeb16cae2`
  - Rollout 日志：`/Users/kyle/.zcode/cli/rollout/model-io-sess_1016f0a2-af40-4b82-a52e-634aeb16cae2.jsonl`（两轮全部 `modelId: "GLM-5.4"`，零切模或降级）

---

## 第一轮对抗性审查（`449a3db0..9d787160`）

- **Job ID**：`job_zcode_554836764c2b`
- **裁决**：不批准（存在 `1 P1 + 9 P2 [Important]` 及 `N1..N11` 改进项）
- **冻结红线核验**：`packages/engine/src/ontolearn_engine/semantic.py`、`packages/contracts/v2/schema.json`、`docs/source-manifest.json`（12/12）、`scripts/review-level*` 均未改动；`learning_ledger.py` `glossaryEntry` 6 键投影严格合规。
- **提出的待修意见摘要**：
  1. `[Important] P1`：Lab 3 (`OwlSemanticsLab.tsx`) 与 Lab 4 (`OwaShaclDriftLab.tsx`) POE 顺序未门控，EXPLAIN/右侧说明在预测前提前泄露答案。
  2. `[Important] P2`：微实验室完成判定过松且不一致（Lab 3 完成 1/10 即标红勾完成、Lab 4/5/6 点击标签页即标完成、Lab 2 删除/清空三元组未重算步骤）。
  3. `[Important] P2`：`TaskPrimerCard.tsx` 正文与自评选项未经 `reading-opened` 门控即展示，与 `MentorPanel.tsx` 不一致。
  4. `[Important] P2`：`micro-lab-engine.ts` 中 `functional` + `shaclMaxCount1` 分支丢失 `owl:sameAs` 紫桥，未能体现两层协同。
  5. `[Important][Pre-existing] P2`：历史 `offline-course-2` attempt 经 `report_record()` 导出或新写操作时可能混写 `offline-course-3` 版本标签。
  6. `[Important] P2`：`test_learning_baselines_v3.py` 缺少注入 `READING_FORBIDDEN_FRAGMENTS` 的负向防泄题测试。
  7. `[Important] P2`：Lab 5 / Lab 6 缺少 `lab-engine-boundary-banner`；`spec.engineBoundaryNote` 为死字段。
  8. `[Important] P2`：Lab 4 + Lab 5 并排态同屏出现两个实心 `sandbox-primary-btn`。
  9. `[Important] P2`：单轨宣传文案与 `Map`/`Studio` 保持 9 张路线卡片兼容的实情未对齐。
  10. `[Important] P2`：用户界面存在 `13E 基准用例 · BLOCK` 与 `取消旧版前 8 条截断` 研发备注文案。
  11. `N1..N11`：传递闭包 2 跳组合 oracle 缺失、OWL 10 项断言覆盖不足、E2E 390px 覆盖面不足、`CrossParadigmGlossary` 在非 Architect 阶段渲染、`baselines.py` 对 `category` 与 `title/summary/selfAssessment` 扫描强度不足、`shell.css:52` `10px` 字号、Lab 2 真清空与自环 SVG 顶部视口裕量、Lab 4 混合域报错文案、LPG 中性对比样式、`plan.md` 阅读数描述校准。

---

## 第二轮增量对抗性复审（`9d787160..b69dd255`）

- **修复提交**：`b69dd255`（`fix(w9): address zcode GLM-5.4 round-1 adversarial review findings`，21 files changed）
- **Job ID**：`job_zcode_ab7133b35169`（复用同会话 `sess_1016f0a2-af40-4b82-a52e-634aeb16cae2`）
- **核验结论**：
  - 上一轮 **`1 P1 + 9 P2 [Important]` 及 `N1..N11` 全部准确关闭（`✅ 关闭`）**。
  - 全量验证已在 `b69dd255` 通过：
    - `npm run verify:sources`（12/12）
    - `node scripts/check-design-harness.mjs`
    - `npm run check`（`eslint` 0 warnings、`prettier --check .`、`typecheck`、`vitest` 108/108 文件 / 3,819 passed、`vite build`、`ruff`、`pytest` 8,453 passed / 54 skipped）
    - `npm run test:e2e`（39 passed / 6 skipped / 0 failed，含 `1440×900` 与 `390×844` 双视口实测与截图审查）
    - `npm run package:dir && npm run release:hygiene`（`{"status": "passed", "platform": "macos"}`）
    - `npm run review:level -- origin/develop b69dd255 --json`（`level: L2`, `mechanical.ok: true`, `sourceManifest.ok: true`）
  - 保留记录的 8 条非阻断 `[Nit]`（不阻断合并，后续迭代可择机收口）：
    1. `R1`：`learning_ledger.py:768` `record_observation` 为不破坏已通过历史 `course-2` 任务的完成标记保留现状，后续可评估是否在未完成任务上滚动。
    2. `R2`：`OwlSemanticsLab.tsx` `owl-toggle-disjoint-tag` 独立切换未声明互斥基线。
    3. `R3`：Lab 4/5 并排态区分 `lab5-engine-boundary-banner` testid。
    4. `R4`：`OwaShaclDriftLab` / `DecisionLoopLab` 将 `markLabCompleted` 移出 `setState` updater。
    5. `R5`：`service.py` `report_record` 使用哨兵默认值区分未传与显式 `None`。
    6. `R6`：为 Lab 5 / Lab 6 编写专属动作/Agent 护栏边界说明常量。
    7. `R7`：差异化 `spec.engineBoundaryNote` 或去重。
    8. `R8`：`test_learning_baselines_v3.py` 增补 `explanation` 注入负向用例。
- **最终裁决**：**`VERDICT: APPROVED (NO DIFFERING OPINIONS)`**
