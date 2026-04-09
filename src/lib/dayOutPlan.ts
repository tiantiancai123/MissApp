/** 今日出游计划：只描述「做什么」，不写死具体店名/地名；「第几家」每次随机变化 */

function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function pickN<T>(arr: readonly T[], n: number): T[] {
  const copy = [...arr];
  const out: T[] = [];
  while (out.length < n && copy.length) {
    const i = Math.floor(Math.random() * copy.length);
    out.push(copy.splice(i, 1)[0]);
  }
  return out;
}

function randomInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

/** 随机一条「选店规则」，避免每次都是「第 5 家」 */
function randomShopPickRule(): string {
  const a = randomInt(1, 12);
  const b = randomInt(1, 10);
  const c = randomInt(2, 5);
  const rules = [
    `搜索结果列表里，从上往下数第 ${a} 个`,
    `同一列表里，从下往上数第 ${b} 个`,
    `先跳过最上面 ${c} 家广告或置顶，再选第 ${randomInt(1, 8)} 个`,
    `按「距离最近」排序后，选第 ${a} 个`,
    `按「评分最高」排序后，选第 ${b} 个`,
    `按「评价人数最多」排序后，选第 ${a} 个`,
    `手指在屏幕上闭眼划一下，划到第 ${randomInt(3, 9)} 个就它`,
    `列表里随机数到第 ${a} 个；若已关门，顺延下一家`,
  ];
  return pick(rules);
}

const LUCKY_COLORS = [
  '蓝色系',
  '绿色系',
  '米白 / 燕麦色',
  '浅灰或炭灰点缀',
  '暖黄或姜黄小面积',
  '酒红或砖红配饰',
  '牛仔蓝',
  '大地色（卡其、驼色）',
  '浅粉或玫瑰粉小面积',
] as const;

const LOOK_HINTS = [
  '画一个淡妆，气色会轻松很多',
  '戴一顶帽子，防晒也遮「没洗头日」',
  '把头发扎起来或编一下，行动更利落',
  '涂一点唇膏就好，别的随缘',
  '戴副眼镜或墨镜，切换一下心情',
  '选一件「今天只想穿它」的上衣',
] as const;

const WEAR_HINTS = [
  '身上有一处呼应今日幸运色即可，不必全身同色',
  '舒适运动鞋 + 能塞进小包的薄外套',
  '层次简单：内搭 + 外套，方便穿脱',
  '宽松一点，方便走路和坐下吃东西',
] as const;

const MAIN_ACTIVITIES = [
  '去离你最近、能爬一小段坡或台阶的自然高处，吹吹风、看看远景（不必登顶）',
  '沿一条你没认真走完过的河边或林荫道散步 40 分钟左右',
  '找一座城市里的免费公园或绿地，带瓶水，慢慢绕一圈',
  '去一家独立书店或图书馆待一小时，翻几本「不会买但想看」的书',
  '骑共享单车或公交多坐两站，在陌生街区下车随意走 20 分钟',
  '找一个室内展馆（美术馆、城市展厅等），挑一个展厅慢慢看',
  '约朋友视频云散步：你出门走，Ta 在屏幕那头陪你聊天',
  '去菜市场或超市生鲜区逛一圈，买一样没吃过的水果或蔬菜',
] as const;

function buildFoodDecisions(): string[] {
  const rule1 = randomShopPickRule();
  const rule2 = randomShopPickRule();
  return [
    `打开外卖或点评 App，搜你想吃的品类，${rule1}（若不足就取最后一个）。`,
    `搜「烤鱼 / 火锅 / 拉面 / 轻食」里最馋的一类，${rule2}；若打烊则顺延下一家。`,
    `不搜店名：走到所在街区，从路口开始数，第 ${randomInt(2, 6)} 家做热食的店就进去（卫生过得去即可）。`,
    `便利店组合：主食 + 饮料 + 小甜品，总价在你心理舒适区间即可。`,
    `只吃「第一眼想吃的」品类，具体哪家交给：${rule1}。`,
  ];
}

let foodDecisionsCache: string[] | null = null;
function foodLine(): string {
  if (!foodDecisionsCache) foodDecisionsCache = buildFoodDecisions();
  return pick(foodDecisionsCache);
}

const SMALL_EXTRAS = [
  '路上拍 3 张「今天才会注意到」的小细节（影子、招牌字、树叶）',
  '给今天的自己发条仅自己可见的动态，一句话记录心情',
  '买一杯没喝过的饮品配方（甜度选「默认」或「少糖」其一）',
  '在备忘录写一句：今天最不想纠结的事，交给随机——然后真的照计划执行',
  '帮陌生人一个小忙：按住电梯、指个路都算数',
] as const;

const CLOSINGS = [
  '差不多了就坐地铁或公交回家，不必卡点，舒服最重要。',
  '返程选「少换乘」的那条线，哪怕多坐一站也好过在站台犹豫。',
  '若已经累了，直接打车或提前回家，计划可以缩水，开心不能缩水。',
] as const;

const FULL_TEMPLATES: (() => string[])[] = [
  () => {
    foodDecisionsCache = buildFoodDecisions();
    const c = pick(LUCKY_COLORS);
    const shopRule = randomShopPickRule();
    return [
      `今日幸运色：${c}。穿搭或包包、鞋带里带一点即可。`,
      `${pick(LOOK_HINTS)}。`,
      `${pick(WEAR_HINTS)}`,
      `主线：穿舒服衣服，去「离家最近、能爬一小段」的山或高地，不追求速度，到视野开阔处停 10 分钟。`,
      `用餐：搜你想吃的（比如烤鱼），${shopRule}；想堂食就现场再搜一次，同样交给随机规则。`,
      `${pick(SMALL_EXTRAS)}`,
      pick(CLOSINGS),
    ];
  },
  () => {
    foodDecisionsCache = buildFoodDecisions();
    const c = pick(LUCKY_COLORS);
    const r1 = randomShopPickRule();
    const r2 = randomShopPickRule();
    return [
      `今天的色系灵感：${c}。`,
      `${pick(LOOK_HINTS)}；${pick(WEAR_HINTS)}`,
      `出门后先做一件「轻量户外」：河边、公园环线、或陌生街区步行，时间以「微微出汗但不累」为准。`,
      `吃饭交给随机：搜你最想吃的品类，${r1}；若心里抗拒就换成：${r2}。`,
      `${pick(SMALL_EXTRAS)}`,
      pick(CLOSINGS),
    ];
  },
  () => {
    foodDecisionsCache = buildFoodDecisions();
    return [
      `今日不设具体地点：只做「动一动 → 吃一顿 → 收一收」三件事。`,
      `${pick(LOOK_HINTS)}。幸运色倾向：${pick(LUCKY_COLORS)}。`,
      `动一动：${pick(MAIN_ACTIVITIES)}`,
      `吃一顿：${foodLine()}`,
      `收一收：${pick(CLOSINGS)}`,
    ];
  },
];

/**
 * 生成一版「今日出游计划」步骤列表（每条一行展示）
 */
export function generateDayOutPlan(): string[] {
  foodDecisionsCache = null;

  if (Math.random() < 0.45) {
    return pick(FULL_TEMPLATES)();
  }

  foodDecisionsCache = buildFoodDecisions();
  const color = pick(LUCKY_COLORS);
  const [a1, a2] = pickN([...MAIN_ACTIVITIES], 2);
  return [
    `今日幸运色：${color}。用配饰或单品呼应即可。`,
    `${pick(LOOK_HINTS)}。${pick(WEAR_HINTS)}`,
    `上午或体力好时：${a1}`,
    `中段放松：${pick(SMALL_EXTRAS)}`,
    `用餐：${foodLine()}`,
    `若还有力气：${a2}；若没有了，跳过这条直接收尾。`,
    pick(CLOSINGS),
  ];
}
