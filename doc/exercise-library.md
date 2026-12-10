# 中英文动作库

内置动作库包含 124 个动作，覆盖负重次数、徒手次数、时长、距离与时长四种记录类型。名称保留稳定英文 name，并增加 name_en、name_zh 和 aliases；界面显示中文及英文，可按两种语言搜索。新增版本只补充缺失字段，不覆盖用户已编辑的动作定义，也不修改历史快照。

此前扩展新增 82 个动作，优先覆盖核心抗伸展、抗旋转、抗侧屈、负重行走和后链，同时补充背部、推类、腿部及常见有氧项目。新动作采用与 Hevy 转换脚本一致的确定性 ID；旧动作定义完整保留。辅助引体的重量是辅助配重，负重行走记录单件器械重量与时长，弹力带阻力可写入备注。

器械变式保持独立 ID，例如杠铃俯身划船、史密斯俯身划船、V 把坐姿绳索划船。已存在的 squat、row、plank、pushup、walk ID 保持不变。单侧动作的定义与历史组计数分别保存：动作可以确定为单侧，历史次数的口径仍可能是 unknown。

中文采用常见简体译名，并在有歧义时保留英文和器械说明；这些译名不代表唯一行业标准。主要参考：

- [Hevy 动作目录](https://www.hevyapp.com/exercises/)：英文动作、器械和肌群分类。
- [Hevy 绳索背部动作资料](https://www.hevyapp.com/back-cable-workouts-for-every-level/)：坐姿绳索划船、高位下拉、直臂下拉和面拉的动作区分。
- [YMCA Pallof Press](https://www.seattleymca.org/blog/how-pallof-press)：帕洛夫推的左右侧执行语义。
- [训记动作名称索引](https://github.com/Foveluy/Xunji-movements/blob/main/README.md)：中文命名参考；译名由本应用整理，未复制教学内容或媒体。

[完整动作库 JSON](../examples/exercise_library.json) 可用于数据交换。器械、肌群和记录类型是数据分类，不构成训练处方。

v0.1.11 新增跪姿瑜伽球前滚（Swiss Ball Rollout）和汇聚式器械推胸（Converging Chest Press），两者与健腹轮及通用器械推胸使用独立 ID。内置有氧动作标记 `activity_type: cardio`，活动度训练标记 `mobility`。旧记录通过稳定动作 ID 补充显示分类，不修改历史快照。自定义动作可显式设置 `activity_type`（strength、cardio、mobility、other），未分类默认 strength。

## 器械占用替代集合
`js/substitution-groups.js` 中预编译 30 个训练目的集合，成员引用稳定动作 ID。直接同组才推荐，不做传递闭包；优先不同器械，排除归档及活动分类不一致动作。没有可靠近似替代的动作不强行分组。水平推力组包含普通/汇聚式推胸、哑铃/杠铃卧推和俯卧撑，不包含夹胸；抗伸展组区分前滚与静态支撑。组内动作仅在训练目的上近似，不能直接换算重量、次数或难度。

v0.1.16 新增 Suitcase Carry (Kettlebell)、Leg Press (Plate Loaded)、Leg Press (Selectorized)，原通用腿举及哑铃提箱行走定义不变。三个新动作加入相应预编译替代集合。腿举重量口径见 data-format.md。
