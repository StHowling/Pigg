export const equipmentNames = {
  roman_chair: '罗马椅',
  barbell: '杠铃',
  smith_machine: '史密斯机',
  cable: '绳索',
  bicycle: '自行车',
  dumbbell: '哑铃',
  rowing_machine: '划船机',
  stationary_bike: '固定单车',
  stair_machine: '爬楼机',
  treadmill: '跑步机',
  unspecified: '未指定',
  bodyweight: '自重',
  none: '无器械',
  machine: '器械',
  pullup_bar: '单杠',
  ab_wheel: '健腹轮',
  bench: '训练凳',
  resistance_band: '弹力带',
  kettlebell: '壶铃',
  trap_bar: '六角杠',
  parallel_bars: '双杠',
  elliptical: '椭圆机',
  jump_rope: '跳绳',
  ski_erg: '滑雪机',
  stability_ball: '瑜伽球'
};
export const muscleNames = {
  erector_spinae: '竖脊肌',
  back: '背部',
  core: '核心',
  abdominals: '腹肌',
  quadriceps: '股四头肌',
  glutes: '臀部',
  calves: '小腿',
  rear_deltoids: '三角肌后束',
  latissimus_dorsi: '背阔肌',
  hamstrings: '腘绳肌',
  chest: '胸部',
  shoulders: '肩部',
  posterior_chain: '后链',
  deltoids: '三角肌',
  biceps: '肱二头肌',
  triceps: '肱三头肌',
  hip_flexors: '髋屈肌',
  forearms: '前臂',
  adductors: '内收肌',
  obliques: '腹斜肌',
  traps: '斜方肌',
  upper_back: '上背部',
  lower_traps: '斜方肌下束',
  front_deltoids: '三角肌前束',
  brachialis: '肱肌'
};
export const equipmentLabel = e => equipmentNames[e.equipment] || e.equipment || '未指定';
export const muscleLabel = e => (e.primary_muscles || []).map(m => muscleNames[m] || m).join('、') || '未指定肌群';
export function matchesExercise(e, {
  query = '',
  equipment = '',
  muscle = '',
  status = 'active'
} = {}) {
  if (status === 'active' && e.archived || status === 'archived' && !e.archived) return false;
  if (equipment && e.equipment !== equipment) return false;
  if (muscle && ![...(e.primary_muscles || []), ...(e.secondary_muscles || [])].includes(muscle)) return false;
  const text = [e.name, e.name_zh, e.name_en, ...(e.aliases || []), equipmentLabel(e), muscleLabel(e)].join(' ').normalize('NFKC').toLocaleLowerCase();
  return query.normalize('NFKC').trim().toLocaleLowerCase().split(/\s+/).every(word => text.includes(word));
}
export function filterOptions(exercises, key) {
  const values = [...new Set(exercises.flatMap(e => Array.isArray(e[key]) ? e[key] : [e[key]]).filter(Boolean))];
  const labels = key === 'equipment' ? equipmentNames : muscleNames;
  return values.map(value => [value, labels[value] || value]).sort((a, b) => a[1].localeCompare(b[1], 'zh-CN'));
}
export function chooseExercise(exercises, instances, {
  position = instances.length,
  replace = false
} = {}) {
  if (document.querySelector('#exercise-picker')) return Promise.resolve(null);
  return new Promise(resolve => {
    const dialog = document.createElement('dialog');
    dialog.id = 'exercise-picker';
    dialog.setAttribute('aria-labelledby', 'exercise-picker-title');
    dialog.innerHTML = '<h2 id="exercise-picker-title"></h2><label>搜索动作<input id="picker-query" type="search" placeholder="中文、英文或别名，例如：划船 / row" autocomplete="off"></label><div class="picker-filters"><label>器械<select id="picker-equipment"></select></label><label>肌群<select id="picker-muscle"></select></label></div><label id="picker-position-label">插入位置<select id="picker-position"></select></label><p id="picker-count" role="status"></p><div id="picker-results" class="picker-results"></div><button id="picker-more" hidden>显示更多结果</button><button id="picker-cancel">取消</button>';
    const find = s => dialog.querySelector(s);
    find('#exercise-picker-title').textContent = replace ? '替换动作' : '添加动作';
    const addOptions = (select, options, all) => {
      select.add(new Option(all, ''));
      for (const [value, label] of options) select.add(new Option(label, value));
    };
    addOptions(find('#picker-equipment'), filterOptions(exercises, 'equipment'), '全部器械');
    addOptions(find('#picker-muscle'), filterOptions(exercises, 'primary_muscles'), '全部肌群');
    find('#picker-position').add(new Option('训练开头', '0'));
    instances.forEach((e, i) => find('#picker-position').add(new Option(`在 ${e.snapshot.name_zh || e.snapshot.name} 之后`, String(i + 1))));
    find('#picker-position').value = String(position);
    find('#picker-position-label').hidden = replace;
    let limit = 20,
      settled = false;
    const finish = value => {
      if (settled) return;
      settled = true;
      dialog.close();
      dialog.remove();
      resolve(value);
    };
    function renderResults() {
      const list = exercises.filter(e => matchesExercise(e, {
        query: find('#picker-query').value,
        equipment: find('#picker-equipment').value,
        muscle: find('#picker-muscle').value
      }));
      find('#picker-count').textContent = list.length ? `找到 ${list.length} 个动作，点击名称${replace ? '替换' : '添加'}。` : '没有匹配动作，请调整关键词或筛选。';
      const container = find('#picker-results');
      container.replaceChildren();
      for (const e of list.slice(0, limit)) {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.exerciseId = e.id;
        const name = document.createElement('span');
        name.textContent = e.name_zh ? `${e.name_zh} / ${e.name_en || e.name}` : e.name;
        const detail = document.createElement('small');
        detail.textContent = `${equipmentLabel(e)} · ${muscleLabel(e)}`;
        button.append(name, detail);
        button.onclick = () => finish({
          exerciseId: e.id,
          position: Number(find('#picker-position').value)
        });
        container.append(button);
      }
      find('#picker-more').hidden = list.length <= limit;
    }
    for (const selector of ['#picker-query', '#picker-equipment', '#picker-muscle']) find(selector).addEventListener(selector === '#picker-query' ? 'input' : 'change', () => {
      limit = 20;
      renderResults();
    });
    find('#picker-more').onclick = () => {
      limit += 20;
      renderResults();
    };
    find('#picker-cancel').onclick = () => finish(null);
    dialog.addEventListener('cancel', event => {
      event.preventDefault();
      finish(null);
    });
    document.body.append(dialog);
    renderResults();
    dialog.showModal();
  });
}
