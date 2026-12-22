# LifeLog 数据格式 1.0

应用通过 UTF-8 JSON 交换数据。完整约束见 [JSON Schema](../schemas/data.schema.json)，可导入计划见 [Day A 和 Day B 示例](../examples/training_plan.json)。Schema 与应用存储独立，后续原生应用可以保留稳定 ID 无损迁移。

## 数据包

顶层字段为 `schema_version: "1.0"`、`type`、可选 `exported_at` 和 `data`。`type` 为 `plan`、`analysis` 或 `backup`。`data` 必须包含六个数组：`profile`、`exercises`、`plans`、`plan_versions`、`workouts`、`settings`。没有内容时使用空数组。每个实体的主键统一为 `id`；引用字段使用 `exercise_id`、`plan_id` 和 `plan_version_id`。

所有 ID 为非空字符串。相同 ID 的相同内容重复导入会跳过；不同内容会提示冲突，整次导入不写入。计划更新新增不可变版本，不能以同 ID 覆盖旧版本。完整恢复仅接受 backup，先提供当前数据备份，再确认替换，失败事务回滚。

## 动作与计划

动作必填 `id`、`name`、`tracking_type` 和 `laterality`。记录类型为 `weight_reps`、`bodyweight_reps`、`duration`、`distance_duration`。侧别为 `bilateral`、`unilateral` 或迁移来源不明时的 `unknown`。可附加 aliases、equipment、primary_muscles、secondary_muscles、notes 和 source。

Plan 保存稳定身份和归档状态。PlanVersion 包含 `id`、`plan_id`、`name`、带时区的 `created_at` 和有序 `exercises` 数组。计划动作包含 `exercise_id`、正整数 `target_sets`，可附加 `warmup_sets`、`target_weight`、`weight_unit`、`target_reps`、`target_rep_range: [min,max]`、`target_rir`、`target_duration`、`rest_seconds` 和 notes。指定目标重量时必须指定 lb 或 kg。数组顺序即计划动作顺序。

按计划开始训练时，用户选择“继承上次表现”或“使用计划目标”，也可取消开始。继承模式逐字段优先使用最近一次有已完成组的同动作训练表现，缺失或不兼容时回退到计划目标；计划模式保持目标优先、历史补缺。热身组与工作组分别匹配序号，重量只复用相同单位的数值。单侧未知计数不自动继承；双侧来源标记未知时可复制原始次数作为未完成草稿，不转换原始记录。次数范围只作参考，不推测具体次数。时长和距离可复用兼容历史值；RIR 不作为本次实际值继承。选择只影响本次 Workout，不修改 PlanVersion；可选 prefill_mode 为 history_first 或 plan_first。

## 训练和组

Workout 包含 `id`、`name`、`plan_version_id`（空白训练为 null）、带时区的 `started_at`、`ended_at`、`status`、`notes` 和有序 `exercises`。status 为 active 或 finished；同时仅允许一个 active。训练动作保存自身 id、exercise_id、snapshot、target、skipped 和 sets。snapshot 固定记录时的动作语义，修改动作库不重解释历史。

Set 必填字段见 Schema。重量单位为 lb 或 kg。哑铃、壶铃（equipment 为 dumbbell 或 kettlebell）的 weight 一律记录单只器械重量：双手各持一只时不合计，例如两只 50 lb 哑铃卧推记 50；只用一只时即该只重量。计划 target_weight 同样按单只理解。导入的历史数值保持原样，不做换算。duration_seconds 始终以秒存储；有氧和活动度动作在界面按 mm:ss 录入和显示（也接受 h:mm:ss 或纯分钟数），力量类计时动作仍按秒录入。未知观测使用 null，不能用 0 代替。RIR 只允许整数 0–4、字符串 `"5+"` 或 null。`rep_count_mode` 为 total、per_side 或 unknown，side 为 left、right 或 null。单侧同值默认只记录一次每侧表现，不将次数乘二；分侧记录使用独立组及 side。

计数口径：`bilateral` 指两侧同时发力，一次完整动作计 1 次（total），例如深蹲 10 次记 10。`unilateral` 的次数和时长按每侧记录（per_side）：左右同值时只记一次，例如单臂划船左右各 10 次记 10，不记 20；左右不同时用 side 分开记录。左右交替进行的动作（如死虫式、鸟狗式、登山跑）归为 unilateral，按每侧计。计划中单侧动作的 target_reps、target_rep_range 和 target_duration 同样按每侧理解。`unknown` 只用于导入时无法判断的原始数值，不推测换算。

组类型仅 warmup 和 working。预填组 completed=false、completed_at=null。确认完成后生成带时区完成时间；未完成组保留草稿但不计入实际结果。取消完成清除时间。历史来源没有组级完成时间时，允许 completed=true 且 completed_at=null，但必须带 `source.completion_time_unknown=true`，不能用训练结束时间推测。

时长单位为秒，距离单位为米。非负重动作重量允许为空。练习完成检查依类型要求重量与次数、次数、时长或距离与时长。原始导入记录允许缺失观测；来源异常值留在 source.raw，规范字段不能伪造。

## 导出与恢复

Analysis 导出按所选日期，或在单次训练详情中只针对该次训练，包含已结束训练、有关动作、原始计划版本及 Profile，保留缺失值、草稿完成标记和来源。日期筛选按记录自身时间戳的日期部分，包含起止日。Plan 导出包含计划、版本和有关动作。Backup 包含全部数据，包括未完成训练和设置。

导出下载不等于文件已永久保存。备份时间表示发起导出的时间。应用打开时超过七天提醒备份。真实资料、CSV、转换结果及备份应保存在仓库外。

## Hevy 转换

`scripts/import_hevy.py` 只读取本地文件。先审查真实表头并修改 [映射示例](../examples/hevy-mapping.json)，该文件仅说明映射语法，不代表特定 Hevy 版本的实际表头。

映射值支持列名、`{"constant":"lb"}`、`{"column":"Distance km","scale":1000}` 和 `{"column":"Set type","values":{"normal":"working"}}`。明确单位、类型和时区后执行：

```shell
python scripts/import_hevy.py /outside/repo/hevy.csv --mapping /outside/repo/mapping.json --timezone-offset=-05:00 --output /outside/repo/converted.json
```

无时区日期要求显式 offset；跨夏令时的历史文件应先按每条记录的真实时区规范化为 ISO 8601，不能为整份文件随意指定一个 offset。非 ISO 日期可使用 `--date-format`。输出统计的粒度为 CSV 数据行；有失败行时退出码为 1，且不生成部分数据包。

转换保留 source.raw、源 ID（有时）、RPE、原顺序和计数不确定性。RPE 不转成 RIR。重复源 ID 或确定性指纹避免同源重复导入；内容冲突交由应用拒绝，不静默覆盖。真实数据迁移仍需要在拿到实际文件后核对总量和特殊记录。

顶层六个实体集合的数组顺序不表达业务顺序，导出时按 ID 稳定排序；训练动作、训练组和计划动作的嵌套数组顺序必须保留。当前计划版本按 created_at 选择，时间相同时按 ID 稳定排序；新版本的 created_at 应晚于上一版本。

动作可选 name_zh、name_en、aliases、equipment、primary_muscles、secondary_muscles 和 record_weight。中英文名称不改变稳定 ID。迁移支持 `--timezone America/Indiana/Indianapolis`，逐日期应用夏令时；`--catalog` 关联公开动作库，`--report` 保存迁移计数。所有原始 CSV 和转换 JSON 放在被 Git 忽略的 data 目录或仓库外。

## 训练编排与计划更新

训练中的增删、替换、排序、跳过及热身或工作组数量变更，默认只影响当前 Workout。存在关联 PlanVersion 且编排与计划不同时，训练中不弹出提示，结束训练时提醒一次并提供“保存训练并更新计划”；训练页底部保留手动更新入口。旧数据中的 `plan_update_dismissed_structure` 仍可读取，不再使用。单纯录入实际重量、次数或 RIR 不触发目标更新。

保存时新建 PlanVersion，采用当前未跳过动作的顺序、工作组及热身组数。已有动作保留启动时的目标，新增或替换动作只生成编排，不将实际观测当作目标。当前 Workout.plan_version_id 保持原引用；可选 plan_sync_version_id 记录本次明确保存出的新版本，分析导出同时包含两个相关版本。

分侧记录左右组数相同时按每侧组数生成目标；左右不等、共用与分侧混合或没有工作组时，不擅自生成不匹配的计划，提示用户在计划页明确组数。拒绝更新不影响已保存的本次训练记录。空编排不能覆盖计划。计划已有其他新版本时会先提示，新版本均保留。

结束训练支持保存、保存并更新计划、放弃录入和继续。放弃需明确确认，删除本次活动 Workout，不写入历史；此前已单独确认保存的计划版本不随训练删除。

## 休息计时器

AppSettings 可保存 rest_auto_start（默认 true）、rest_default_seconds（默认 90 秒）、rest_sound_enabled（默认 true）、rest_keep_awake（默认 true，计时进行中请求屏幕常亮）和 rest_timer。rest_timer 为 null 或单个活动计时器对象；它是应用状态，不属于训练组观测，完整备份保留，分析导出不包含设置。

计时器包含 id、workout_id、set_id（手动计时为 null）、label、duration_seconds、status、end_at、remaining_ms 和 notified_at。status 为 running、paused 或 finished；运行时 end_at 为 ISO 8601 截止时间、remaining_ms=null，暂停时 end_at=null、remaining_ms 为冻结的剩余毫秒，结束时剩余为 0。notified_at 表示已处理一次到时提醒，不保证系统实际播放声音。可选 previous 为被本计时器替换、当时仍在进行的上一段休息（单层，不再嵌套）；撤销本计时器对应的组时，若该休息仍未结束则恢复，否则清除计时器。

完成活动训练中的任一力量组（working 或 warmup）都会重新开始自动计时，时长相同。完成有氧、活动度组，或计划 rest_seconds 为 0 的动作，只结束当前休息，不新开计时；关闭自动启动时完成组不改变计时器。计划 rest_seconds 优先，未指定时回退默认。历史编辑不启动自动计时。已完成组的数值只接受满足完成条件的值，编辑中的空值或无效值不写入、不取消完成。撤销对应组、删除对应组或动作，以及结束或放弃训练，会在同一持久化事务中清理相关计时器。休息时长上限为 86400 秒。

剩余时间由 Date.now 与截止时间计算，暂停剩余独立保存；后台定时回调是否执行不影响回到页面后的时间校准。加减时间保持暂停状态；到时后增加时间可重新启动。自动启动与声音偏好分别保存，关闭自动启动不会取消当前时钟。到时处理标记避免刷新或回到前台后重复提醒。iPhone 声音受用户手势、静音及后台策略影响，界面提供试播入口，前台显示结束状态。计时运行时在支持 Screen Wake Lock 的浏览器中请求屏幕常亮，暂停、结束或取消时释放；这只能避免自动锁屏，不能让后台网页发声。

## 实际训练回顾与分析导出（v0.1.11）

- Exercise 可选 `activity_type` 为 `strength`、`cardio`、`mobility`、`other`。优先采用快照显式值；旧快照按稳定动作 ID 查内置分类，未知默认 strength。力量热身、力量工作组、有氧、活动度分别汇总，不用 duration 区分力量与有氧。未完成组不计入统计。
- 结束训练时列出已有合法录入但未确认的组（含可能尚未执行的预填值）。用户可以返回逐组确认或保留草稿；不自动确认，也不推测时间。
- 完成确认时间线按 completed_at 排序，未知时间单独列出，时间相同不推测顺序。计划动作顺序保留在 PlanVersion，Workout.exercises 是可编辑列表顺序，时间戳仅代表确认时间，不是动作开始或真实执行顺序。
- 历史动作归属修正只接受记录类型、侧别、负重字段及活动分类兼容的动作；保留全部 Set、原始计划引用和 target。`exercise_corrections` 记录原动作 ID、快照与修正时间；此前 `last` 仅是原动作参考，不能当作新动作的可比历史。
- 完整和精简分析包均提供顶层 `analysis_metadata`，包含每场训练分类统计、确认时间线（known/unknown），不修改 `data` 中的观测或计划。完整分析仍可按旧规则导入。精简分析包 `analysis_metadata.compact=true` 只供分析，不允许导入/恢复；其副本移除 `last.last`、`last.source.raw`，保留 immediate prior 的观测字段、来源信息及可用原始日期/名称（`last.source.workout_context_raw`）。实际组的 `source.raw` 和完整备份不变。新训练预填只保存直接上一组参考，不递归复制旧 last。

## 历史修正草稿（v0.1.13）

打开已结束训练时在内存副本上编辑，包括组数值、完成标记、动作、起止时间和备注；点击「保存修改」后整体校验并在一次事务中替换该 Workout，失败时草稿保留。放弃修改恢复到已保存版本。补录训练同样从草稿开始，保存前不写入历史。存在未保存修改时，离开该记录或应用更新前需确认。进行中的训练仍逐次自动保存。

## 器械占用替代（v0.1.12）
Workout 中的 ExerciseInstance 可选 `substitution`，包含 `scope`（session 或 plan）、`reason`（equipment_unavailable）、原计划投影 `plan_exercise_id`、`plan_snapshot`、`plan_target`、`plan_sets` 以及按选择顺序保存的 `events`（from_exercise_id、to_exercise_id、selected_at、scope）。实际 `exercise_id`、snapshot、target、sets 始终记录真实替代动作，不改原 PlanVersion。推荐基于静态同组集合。临时替代在普通编排比较/同步中投影为原动作和原组结构，不把替代专用组数、重量或跳过状态写回计划；原位置仍可重排。永久替代需独立确认，仅在当前计划版本未发生外部更新且原动作身份唯一时创建只修改该位置的新版本；其他临时改动仍单独处理。原器械的重量不转移，替代动作可继承自身历史；跨记录类型或侧别的次数/时间目标不转移。当前仅支持无已完成组且无分侧组的整体替代；保留已完成动作并另加新动作可处理中途占用。分析导出保留替代事件及相关动作定义。

## 计时力量余量与器械负重口径（v0.1.16）
Set 可选 `time_in_reserve_seconds`（非负整数或 null），为计时力量动作的主观剩余可坚持秒数，0 表示无余量，null 或缺失表示未知。PlanVersion 的动作可选 `target_time_in_reserve_seconds`，目标不预填到实际观测。次数型力量继续使用 RIR；有氧/活动度不使用余量控件。旧计时动作 `rir` 保留原值，未自动转换；历史编辑可手动清除旧 RIR、单独填写 TIR。统计不得将旧计时 RIR 当作剩余秒数或动态次数 RIR。单侧动作按每侧记录，余量不同使用现有分侧记录；不自动计算左右平均。替代时仅兼容余量类型传递目标，不继承实际余量。
Exercise 可选 `weight_basis`：`plates_total_excluding_sled`（额外挂片总重量，不含滑架或起始阻力）或 `selected_stack`（插销配重刻度）。原通用腿举保持原 ID 和未知口径；新的两个变式独立 ID。历史动作归属修正时明确确认重量口径一致，不自动换算；不同变式不共享历史预填。壶铃提箱行走与哑铃变式独立 ID，均记录单只器械重量、每侧持续时间。

## 计划页逐动作编辑（v0.1.17）
计划卡片展开后可查看各动作的目标、热身组数、休息及备注。直接修改单个动作或更换动作后，明确保存才创建新 PlanVersion（时间晚于原版本）；保留其余动作及计划字段，已有 Workout 和 PlanVersion 不变。修改目标支持固定预填次数与次数范围分别填写，空值为未指定；休息 0 表示不自动计时。更换动作沿用普通替代目标规则，不复制旧负重或不兼容余量。没有变化时不生成新版本。JSON 编辑/导入仍保留。

## 计划页动作编排（v0.1.18）
计划页支持直接添加动作（复用动作库选择器及插入位置）、删除及上下移动。新增动作默认1个工作组，其余目标不推测，由用户确认保存。删除需要确认；显式删除最后一个动作可保留空计划，便于重新编排。每次实际修改独立创建新 PlanVersion；数组顺序为执行顺序，原计划有显式 order 时同步更新为从0开始的顺序。未修改的目标和元数据保留，历史及进行中训练不变。取消无写入，无需数据库迁移。

## 历史动作与计划同步（v0.1.19）

历史归属纠正保留原 `plan_version_id`、组和修正链。用户可以仅保存历史，或在当次或稍后确认同步。同步只处理最新计划中可唯一匹配的原动作，排除仅本次替代、重复歧义、已存在的目标及不可用动作。新版本基于最新计划创建，保留组数、顺序和其他目标，移除被替换项的 `target_weight`。历史记录的 `plan_sync_version_id` 和 `plan_sync_structure` 指向此次同步结果，随历史和新版本一起提交。后续预填仍按已修正动作的 ID 和兼容口径查找。

[原生迁移](phase-ii-plan.md)以完整的 1.0 备份为输入。二阶段提出的生活记录与联合导出尚未加入本格式。

## 分段训练（v0.1.20）

Workout 可选 `pause_intervals`，缺省按无暂停处理。区间含带时区的 `started_at`、`ended_at` 和可选字符串 `notes`。区间按时间排序、互不重叠，位于训练起止之间。只有 active 训练的末段可用 null 结束时间表示暂停中，此时不能存在组间计时器。暂停中结束训练时以同一时间关闭区间。恢复应用不会自动继续训练。

完整与精简分析均在 `analysis_metadata.workouts[].timing` 提供 `elapsed_seconds`、`paused_seconds` 与 `training_seconds`（前两者之差）。异常起止时间返回 null。正常组间休息计入训练。暂停原因随记录导出。分析组间时间时扣除相交的主动暂停，剩余时间仍包含动作执行与确认。
