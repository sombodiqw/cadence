function normalizeForFilter(value) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

const BLOCKED_CHANNEL_RE =
  /\b(news|stiri|stirile|pro\s?tv|digi\s?24|antena\s?[13]|observator|romania\s?tv|realitatea|euronews|bbc|cnn|fox\s?news|sky\s?news|al\s?jazeera|reuters|associated\s?press|bloomberg|cnbc|msnbc|vice\s?news|tvr|kanal\s?d|prima\s?tv|b1\s?tv|hotnews|recorder|g4media|libertatea|adevarul|zf\s?live|netflix|hbo|disney|warner\s?bros|universal\s?pictures|paramount|sony\s?pictures|lionsgate|ign|gamespot|tedx?|ted-ed|linus\s+tech|mkbhd|veritasium|kurzgesagt|mrbeast|pewdiepie|espn|uefa|fifa|nba|nfl|ufc|formula\s?1)\b/i;

const HARD_NON_MUSIC_TITLE_RE =
  /\b(breaking\s+news|stirile\s+pro\s?tv|stiri\b|stirile\b|observator\s+(?:news|antena|tv)|telejurnal|buletin\s+de\s+stiri|full\s+movie|film\s+intreg|film\s+complet|official\s+trailer|movie\s+trailer|teaser\s+trailer|spot\s+publicitar|reclama\b|tv\s+commercial|podcast\b|full\s+episode|episodul\s+\d+|emisiune\b|reportaj\b|ancheta\b|press\s+conference|conferinta\s+de\s+presa|audiobook|walkthrough|playthrough|let'?s\s+play|unboxing|gameplay|tutorial\b|how\s+to\b|documentary|documentar\b|reacting\s+to|reaction\s+to|stream\s+highlights|livestream|live\s+stream|stand[\s-]?up\s+comedy|rezumat\s+meci|match\s+highlights|goals\s+and\s+highlights|tech\s+review|benchmark|speedrun|coding\s+tutorial|cooking\s+recipe|reteta\b|workout\s+routine|#shorts\b)\b/i;

const SOFT_NON_MUSIC_TITLE_RE =
  /\b(news|trailer|teaser|movie|film|episode|season|sezonul|interview|interviu|reaction|vlog|review|commentary|explained|recap|highlights|speech|lecture|sermon|webinar|commercial|advert|advertisement|sponsored|promo|q&a|tier\s+list|top\s+10|top\s+20|prank|challenge|gaming|minecraft|fortnite|valorant|cs2|gta|podcast|unbox|diy|recipe|comedy|sketch|parody|meme|compilation|fails|debate|dezbatere|politica)\b/i;

const STRONG_MUSIC_TITLE_RE =
  /\b(official\s+(?:music\s+)?video|official\s+audio|lyric\s+video|lyrics|versuri|audio|remix|feat\.?|ft\.?|prod\.?|freestyle|acoustic|instrumental|visualizer|visualiser|music\s+video|mv\b|single|album|song|piesa|melodie|videoclip)\b/i;

const STRONG_MUSIC_CHANNEL_RE = /(-\s*topic$|vevo\b|records\b|music\b|recordings\b|sound\b)/i;

const ARTIST_TITLE_SPLIT_RE = /^[^-–—]{2,50}\s+[-–—]\s+[^-–—]{2,}/;

/**
 * Parse YouTube Data API v3 ISO-8601 duration (e.g. "PT3M42S", "PT1H2M10S") into seconds.
 */
export function parseIso8601DurationSec(iso) {
  const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i.exec(String(iso || '').trim());
  if (!m) return 0;
  const h = Number.parseInt(m[1] || '0', 10) || 0;
  const min = Number.parseInt(m[2] || '0', 10) || 0;
  const s = Number.parseInt(m[3] || '0', 10) || 0;
  return h * 3600 + min * 60 + s;
}

/**
 * Filter YouTube candidates down to actual songs/music videos, excluding
 * news clips, ads/commercials, movies, trailers, podcasts, vlogs, and talk shows.
 */
export function isLikelyMusicVideo(rawTitle, channel, durationSec, options = {}) {
  const strict = Boolean(options.strict);
  const minSec = options.minSec ?? (strict ? 60 : 45);
  const maxSec = options.maxSec ?? (strict ? 600 : 900);

  // When YouTube Data API categoryId is known, enforce official Music category (10)
  if (options.categoryId !== undefined && options.categoryId !== null && String(options.categoryId).trim() !== '') {
    if (String(options.categoryId).trim() !== '10') return false;
  }

  if (!Number.isFinite(durationSec) || durationSec < minSec || durationSec > maxSec) {
    return false;
  }

  const normTitle = normalizeForFilter(rawTitle);
  const normChannel = normalizeForFilter(channel);
  if (!normTitle) return false;

  if (normChannel && BLOCKED_CHANNEL_RE.test(normChannel)) return false;
  if (HARD_NON_MUSIC_TITLE_RE.test(normTitle)) return false;

  const hasMusicSignal =
    STRONG_MUSIC_TITLE_RE.test(normTitle) ||
    STRONG_MUSIC_CHANNEL_RE.test(normChannel) ||
    ARTIST_TITLE_SPLIT_RE.test(String(rawTitle || '').trim());

  if (SOFT_NON_MUSIC_TITLE_RE.test(normTitle) && (!hasMusicSignal || strict)) {
    return false;
  }

  // In strict mode (without verified categoryId=10), require a positive music signal so non-music videos never slip through
  if (strict && String(options.categoryId || '') !== '10' && !hasMusicSignal) {
    return false;
  }

  // In strict mode (Smart Shuffle / watch-related), long (>8m) videos without a music signal are usually talks/mixes
  if (strict && durationSec > 480 && !hasMusicSignal) {
    return false;
  }

  return true;
}

const OFFICIAL_MV_RE = /\b(official\s+music\s+video|official\s+video|videoclip\s+oficial|official\s+mv)\b/i;
const MUSIC_VIDEO_RE = /\b(music\s+video|videoclip|m\/v|official\s+visualizer)\b/i;
const OFFICIAL_CHANNEL_RE = /(vevo\b|official\b|records\b|music\b|entertainment\b)/i;
const LYRIC_UNOFFICIAL_RE =
  /\b(lyric\s+video|lyrics|versuri|color\s+coded|karaoke|instrumental|sped\s+up|slowed|nightcore|8d\s+audio|bass\s+boosted|fan\s+made|fan\s+video|unofficial|amv\b)\b/i;
const STATIC_AUDIO_RE = /\b(official\s+audio|audio\s+only|\(audio\)|\[audio\])\b/i;

/**
 * Ranks YouTube music video candidates so official music videos appear first
 * and lyric/unofficial/static-audio uploads sink below them.
 */
export function scoreOfficialMusicVideo(rawTitle, channel, query = '') {
  const normTitle = normalizeForFilter(rawTitle);
  const normChannel = normalizeForFilter(channel);
  const normQuery = normalizeForFilter(query);

  let score = 0;
  if (OFFICIAL_MV_RE.test(normTitle)) score += 60;
  else if (MUSIC_VIDEO_RE.test(normTitle)) score += 25;

  if (OFFICIAL_CHANNEL_RE.test(normChannel) && !/-\s*topic$/i.test(normChannel)) {
    score += 35;
  }

  if (LYRIC_UNOFFICIAL_RE.test(normTitle) && !LYRIC_UNOFFICIAL_RE.test(normQuery)) {
    score -= 80;
  }
  if (STATIC_AUDIO_RE.test(normTitle) || /-\s*topic$/i.test(normChannel)) {
    score -= 60;
  }

  return score;
}
