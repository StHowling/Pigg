# 外部 LLM 工作流程

1. 在数据页选择日期范围，导出或复制完整/精简分析 JSON（精简包只用于模型分析，不用于恢复）。只分析一次训练时，在历史中打开该次训练，点击「复制本次精简分析 JSON」或「导出本次分析数据」。
2. 将 JSON、data-format.md、data.schema.json 和 training_plan.json 交给外部 LLM。
3. 要求根据 Profile、原始训练、RIR、计划顺序、可编辑动作列表、完成确认时间线和缺失信息分析，不把 null 当 0，不把未完成组当完成组，不猜测单侧计数。
4. 要求 LLM 返回 type=plan 的 1.0 数据包，包含有关动作、Plan 及新的 PlanVersion；其他集合用空数组。已有 ID 保持稳定，新版本使用新 ID。目标重量注明单位。单侧动作（laterality=unilateral）的目标次数和时长按每侧填写，不填左右合计；双侧动作按两侧同时完成的次数填写。哑铃、壶铃动作的 target_weight 填单只重量，不填两只合计。target_duration 以秒为单位。
5. 在数据页粘贴 JSON，校验预览后确认导入。新训练使用新版本，旧训练保持原版本。

应用不连接 LLM API。上传文件由用户在外部工具中主动完成。

读取 `analysis_metadata` 的分类计数和完成确认时间线时，不将有氧计入力量工作组，不将完成确认时间当作真实动作开始时间。无时间戳组、未确认组以及被修正动作的原始 `last` 参考应分别处理。

计时型力量动作分析 TIR（`time_in_reserve_seconds`），不把旧 RIR 当成秒，也不将 TIR 与次数型 RIR 平均。对腿举按独立动作 ID 与 `weight_basis` 比较，挂片重量不含滑架，通用腿举口径未知。
