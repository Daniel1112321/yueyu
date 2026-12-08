import { describe, expect, it } from 'vitest';
import { buildEnvironmentContext, clearWeatherCache, extractWeatherLocation, needsWeather, WEATHER_ATTRIBUTION_INSTRUCTION, WEATHER_RELEVANCE_INSTRUCTION } from '../electron/environment-context.mjs';

describe('system time and weather context', () => {
  it('always exposes system-local time without a network request', async () => {
    const fetchImpl = async () => { throw new Error('should not fetch'); };
    const value = await buildEnvironmentContext('现在几点', { date: new Date('2026-07-17T08:30:00Z'), fetchImpl });
    expect(value).toContain('系统当地时间');
    expect(value).not.toContain('当前天气');
  });

  it('detects weather intent and injects a concise live observation', async () => {
    clearWeatherCache();
    expect(needsWeather('北京天气怎么样')).toBe(true);
    expect(extractWeatherLocation('北京天气怎么样')).toBe('北京');
    const fetchImpl = async () => ({ ok: true, json: async () => ({
      nearest_area: [{ areaName: [{ value: 'Beijing' }] }],
      current_condition: [{ temp_C: '28', FeelsLikeC: '30', humidity: '61', windspeedKmph: '9', lang_zh: [{ value: '晴' }] }],
    }) });
    const value = await buildEnvironmentContext('北京天气怎么样', { date: new Date(), fetchImpl, now: 1 });
    expect(value).toContain('当前天气（Beijing）：晴，28°C');
  });

  it('requires a natural user-side weather lead-in before the companion responds', () => {
    expect(WEATHER_ATTRIBUTION_INSTRUCTION).toContain('用户所在地或用户指定的地点');
    expect(WEATHER_ATTRIBUTION_INSTRUCTION).toContain('你那边的天气很热呢，我这儿也一样');
    expect(WEATHER_ATTRIBUTION_INSTRUCTION).toContain('不要冷不丁只说');
    expect(WEATHER_ATTRIBUTION_INSTRUCTION).toContain('无需生硬解释查询过程');
  });

  it('keeps weather as low-priority context instead of a default conversation topic', () => {
    expect(WEATHER_RELEVANCE_INSTRUCTION).toContain('低优先级');
    expect(WEATHER_RELEVANCE_INSTRUCTION).toContain('不能仅仅因为系统提供了天气数据');
    expect(WEATHER_RELEVANCE_INSTRUCTION).toContain('优先回应用户当前内容');
  });
});
