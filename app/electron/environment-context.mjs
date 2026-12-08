const weatherCache = new Map();
const WEATHER_TTL_MS = 10 * 60 * 1000;

export const WEATHER_ATTRIBUTION_INSTRUCTION = '实时天气对应用户所在地或用户指定的地点。只要回复主动关联天气，尤其是用户当前没有先提天气时，要先自然点明用户那边的天气，再顺着角色口吻回应，例如“你那边的天气很热呢，我这儿也一样”。不要冷不丁只说“好巧，我这儿也很热”或只描述自己这边，让用户不知道天气话题从哪里来。无需生硬解释查询过程或数据来源。';
export const WEATHER_RELEVANCE_INSTRUCTION = '天气只是低优先级的环境背景，不能仅仅因为系统提供了天气数据就在回复里提及。只有用户正在谈天气，近期话题与出行、穿衣或身体感受明确相关，或者异常天气确实值得提醒时才使用天气信息；其他时候忽略天气，优先回应用户当前内容、延续近期对话和角色关系。';

export function needsWeather(text) {
  return /天气|气温|温度|下雨|降雨|下雪|湿度|weather|temperature|rain|snow/i.test(String(text || ''));
}

export function extractWeatherLocation(text) {
  const value = String(text || '').trim();
  const match = value.match(/(?:查|看|告诉我|想知道)?\s*([\p{Script=Han}A-Za-z·\- ]{2,24}?)(?:的|现在|今天|明天)?(?:天气|气温|温度)/u);
  const location = match?.[1]?.trim().replace(/^(现在|今天|明天|当地|这里|那边)$/, '');
  return location || '';
}

export function formatSystemTime(now = new Date()) {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'system-local';
  const local = new Intl.DateTimeFormat('zh-CN', {
    dateStyle: 'full', timeStyle: 'long', hour12: false,
  }).format(now);
  return `系统当地时间：${local}（时区：${zone}）`;
}

function weatherLine(payload) {
  const current = payload?.current_condition?.[0];
  if (!current) return '';
  const nearest = payload?.nearest_area?.[0];
  const place = nearest?.areaName?.[0]?.value || nearest?.region?.[0]?.value || '当前位置';
  const condition = current.lang_zh?.[0]?.value || current.weatherDesc?.[0]?.value || '未知';
  return `当前天气（${place}）：${condition}，${current.temp_C ?? '?'}°C，体感 ${current.FeelsLikeC ?? '?'}°C，湿度 ${current.humidity ?? '?'}%，风速 ${current.windspeedKmph ?? '?'} km/h。`;
}

export async function fetchWeather(location = '', { fetchImpl = fetch, now = Date.now() } = {}) {
  const key = location.trim().toLocaleLowerCase() || '__auto__';
  const cached = weatherCache.get(key);
  if (cached && now - cached.at < WEATHER_TTL_MS) return cached.value;
  const path = location.trim() ? `/${encodeURIComponent(location.trim())}` : '';
  try {
    const response = await fetchImpl(`https://wttr.in${path}?format=j1&lang=zh`, {
      headers: { 'user-agent': 'YueYu-Desktop-Companion/0.1' },
      signal: AbortSignal.timeout(2500),
    });
    if (!response.ok) return '天气服务暂时不可用。';
    const value = weatherLine(await response.json()) || '天气服务没有返回当前实况。';
    weatherCache.set(key, { at: now, value });
    return value;
  } catch {
    return '天气服务暂时不可用。';
  }
}

export async function buildEnvironmentContext(userText, options = {}) {
  const lines = [formatSystemTime(options.date || new Date())];
  if (needsWeather(userText)) lines.push(await fetchWeather(extractWeatherLocation(userText), options));
  return lines.join('\n');
}

export function clearWeatherCache() { weatherCache.clear(); }
