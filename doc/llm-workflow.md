# 外部 LLM 工作流程

1. 在数据页选择日期范围，导出或复制分析 JSON。
2. 将 JSON、data-format.md、data.schema.json 和 training_plan.json 交给外部 LLM。
3. 要求根据 Profile、原始训练、RIR、执行顺序和缺失信息分析，不把 null 当 0，不把未完成组当完成组，不猜测单侧计数。
4. 要求 LLM 返回 type=plan 的 1.0 数据包，包含有关动作、Plan 及新的 PlanVersion；其他集合用空数组。已有 ID 保持稳定，新版本使用新 ID。目标重量注明单位。
5. 在数据页粘贴 JSON，校验预览后确认导入。新训练使用新版本，旧训练保持原版本。

应用不连接 LLM API。上传文件由用户在外部工具中主动完成。
