// 初期世界の定義(場所・住人)と、ルールベースのスケジュール。
export const GRID = { w: 20, h: 14 };

export const LOCATIONS = [
  { id: 'bakery', name: 'パン屋', emoji: '🥖', kind: 'bakery', x: 1, y: 1, w: 4, h: 3 },
  { id: 'smithy', name: '鍛冶屋', emoji: '🔨', kind: 'smithy', x: 6, y: 1, w: 4, h: 3 },
  { id: 'clinic', name: '診療所', emoji: '🏥', kind: 'clinic', x: 11, y: 1, w: 3, h: 3 },
  { id: 'shrine', name: '神社', emoji: '⛩️', kind: 'shrine', x: 15, y: 1, w: 4, h: 4 },
  { id: 'well', name: '井戸', emoji: '🪣', kind: 'well', x: 1, y: 5, w: 4, h: 3 },
  { id: 'plaza', name: '広場', emoji: '⛲', kind: 'plaza', x: 7, y: 5, w: 6, h: 4 },
  { id: 'tavern', name: '酒場', emoji: '🍶', kind: 'tavern', x: 14, y: 6, w: 5, h: 3 },
  { id: 'farm', name: '畑', emoji: '🌾', kind: 'field', x: 1, y: 9, w: 6, h: 4 },
  { id: 'housing', name: '住宅地', emoji: '🏘️', kind: 'housing', x: 8, y: 10, w: 11, h: 3 },
];

export const LOC_BY_ID = Object.fromEntries(LOCATIONS.map((l) => [l.id, l]));
export const LOCATION_IDS = LOCATIONS.map((l) => l.id);

// 架空の人物。実在の人物とは無関係。id は英小文字。
export const VILLAGER_DEFS = [
  { id: 'kenji', name: '健二', age: 45, job: '鍛冶屋', personality: '寡黙だが面倒見がいい', emoji: '🔨', color: '#c0754d', homeId: 'housing', workId: 'smithy' },
  { id: 'sakura', name: 'さくら', age: 28, job: 'パン屋', personality: '明るくておしゃべり好き', emoji: '🥐', color: '#f2a65a', homeId: 'housing', workId: 'bakery' },
  { id: 'genzo', name: '源蔵', age: 72, job: '農家', personality: '昔話が好きな頑固者', emoji: '🌾', color: '#8a9a4b', homeId: 'housing', workId: 'farm' },
  { id: 'hinata', name: 'ひなた', age: 12, job: '子ども', personality: '元気で好奇心いっぱい', emoji: '🎈', color: '#59b4e0', homeId: 'housing', workId: 'plaza' },
  { id: 'mio', name: '澪', age: 34, job: '医者', personality: '冷静で世話焼き', emoji: '💊', color: '#6bbf9a', homeId: 'housing', workId: 'clinic' },
  { id: 'tatsukichi', name: '辰吉', age: 52, job: '酒場の主人', personality: '噂好きで声が大きい', emoji: '🍶', color: '#d9534f', homeId: 'housing', workId: 'tavern' },
  { id: 'kaede', name: '楓', age: 24, job: '巫女', personality: 'おっとりして信心深い', emoji: '⛩️', color: '#e87fa5', homeId: 'housing', workId: 'shrine' },
  { id: 'shin', name: '慎', age: 38, job: '水守', personality: '心配性で几帳面', emoji: '🪣', color: '#4f86c6', homeId: 'housing', workId: 'well' },
  { id: 'toyo', name: 'トヨ', age: 66, job: '野菜売り', personality: '占い好きの世話役', emoji: '🥕', color: '#e0a030', homeId: 'housing', workId: 'farm' },
  { id: 'rin', name: '凛', age: 30, job: '行商人', personality: '好奇心旺盛で話し上手', emoji: '🎒', color: '#9b6bd1', homeId: 'housing', workId: 'plaza' },
];

const INITIAL_REL = [
  ['kenji', 'genzo', 20],
  ['sakura', 'tatsukichi', 10],
  ['mio', 'toyo', 15],
  ['kaede', 'toyo', 10],
  ['shin', 'tatsukichi', -8],
  ['rin', 'kenji', 5],
  ['hinata', 'sakura', 20],
  ['hinata', 'genzo', 15],
];

export function createInitialRelationships() {
  const rel = {};
  for (const a of VILLAGER_DEFS) {
    rel[a.id] = {};
    for (const b of VILLAGER_DEFS) if (a.id !== b.id) rel[a.id][b.id] = 0;
  }
  for (const [a, b, v] of INITIAL_REL) {
    rel[a][b] = v;
    rel[b][a] = v;
  }
  return rel;
}

export function createInitialWorld() {
  return {
    time: { day: 1, hour: 6 },
    villagers: VILLAGER_DEFS.map((d) => ({
      ...d,
      locationId: d.homeId,
      status: 'awake',
      thought: '今日も一日がんばろう',
      memories: [],
    })),
    relationships: createInitialRelationships(),
  };
}

export const isNight = (hour) => hour >= 22 || hour < 5;

// ルールベースの行き先(LLM が失敗したとき、およびプロンプトの「ふだんの行き先」ヒント)。
// ctx: { rng, worldKinds: Set<'storm'|'festival'|'traveler'|'custom'> }
export function defaultDestination(v, hour, ctx) {
  const { rng, worldKinds = new Set() } = ctx;
  if (isNight(hour)) return v.homeId;
  if (worldKinds.has('storm')) {
    // 嵐の日は屋外で働く人は家へ、夕方は酒場へ
    if (hour >= 18 && hour <= 20 && v.age >= 15) return 'tavern';
    if (['farm', 'well', 'plaza'].includes(v.workId) || v.age < 15) return v.homeId;
    return hour >= 21 ? v.homeId : v.workId;
  }
  if (worldKinds.has('festival') && hour >= 15 && hour <= 21) return 'plaza';
  if (worldKinds.has('traveler') && hour >= 12 && hour <= 17 && rng() < 0.5) return 'plaza';
  if (v.age < 15) {
    if (hour < 8) return v.homeId;
    if (hour >= 18) return v.homeId;
    return rng() < 0.7 ? 'plaza' : ['well', 'farm', 'bakery'][Math.floor(rng() * 3)];
  }
  if (hour < 7) return v.homeId;
  if (hour === 12 && rng() < 0.6) return 'plaza';
  if (hour <= 17) return rng() < 0.12 ? 'plaza' : v.workId;
  if (hour <= 20) {
    if (v.workId === 'shrine' && rng() < 0.5) return 'shrine';
    return rng() < 0.7 ? 'tavern' : 'plaza';
  }
  return v.homeId;
}
