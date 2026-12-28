import { AppLanguage, MusicSource } from '../types';

export interface UiStrings {
  locale: string;
  continuePlaying: string;
  upNext: string;
  searchShort: string;
  videoWallpaper: string;
  queue: string;
  settings: string;
  clearDeskActive: string;
  nowPlaying: string;
  findLyrics: string;
  tabs: {
    Themes: string;
    Light: string;
    Video: string;
    Clock: string;
    Colors: string;
    Desktop: string;
    Stickers: string;
    Lyrics: string;
    General: string;
  };
}

const DICT: Record<AppLanguage, UiStrings> = {
  en: {
    locale: 'en-US',
    continuePlaying: 'Continue Playing',
    upNext: 'Up next',
    searchShort: 'Search',
    videoWallpaper: 'Video',
    queue: 'Queue',
    settings: 'Cadence Studio Settings',
    clearDeskActive: 'Clear Desk active · Click anywhere or press Esc to return',
    nowPlaying: 'Now Playing',
    findLyrics: 'Find Lyrics',
    tabs: { Themes: 'Themes', Light: 'Light', Video: 'Video', Clock: 'Clock', Colors: 'Colors', Desktop: 'Desktop', Stickers: 'Stickers', Lyrics: 'Lyrics', General: 'General' },
  },
  es: {
    locale: 'es-ES',
    continuePlaying: 'Seguir escuchando',
    upNext: 'A continuación',
    searchShort: 'Buscar',
    videoWallpaper: 'Video',
    queue: 'Cola',
    settings: 'Ajustes de Cadence',
    clearDeskActive: 'Escritorio limpio · Haz clic o pulsa Esc para volver',
    nowPlaying: 'Reproduciendo',
    findLyrics: 'Buscar letras',
    tabs: { Themes: 'Temas', Light: 'Luz', Video: 'Video', Clock: 'Reloj', Colors: 'Colores', Desktop: 'Diseño', Stickers: 'Stickers', Lyrics: 'Letras', General: 'General' },
  },
  fr: {
    locale: 'fr-FR',
    continuePlaying: 'À suivre',
    upNext: 'Suivant',
    searchShort: 'Rechercher',
    videoWallpaper: 'Vidéo',
    queue: 'File',
    settings: 'Paramètres Cadence',
    clearDeskActive: 'Bureau épuré · Cliquez ou appuyez sur Échap',
    nowPlaying: 'En lecture',
    findLyrics: 'Trouver paroles',
    tabs: { Themes: 'Thèmes', Light: 'Lumière', Video: 'Vidéo', Clock: 'Horloge', Colors: 'Couleurs', Desktop: 'Lecteur', Stickers: 'Stickers', Lyrics: 'Paroles', General: 'Général' },
  },
  de: {
    locale: 'de-DE',
    continuePlaying: 'Nächste Titel',
    upNext: 'Als Nächstes',
    searchShort: 'Suchen',
    videoWallpaper: 'Video',
    queue: 'Warteschlange',
    settings: 'Cadence Einstellungen',
    clearDeskActive: 'Freier Desktop · Klicken oder Esc drücken',
    nowPlaying: 'Läuft gerade',
    findLyrics: 'Songtext laden',
    tabs: { Themes: 'Designs', Light: 'Licht', Video: 'Video', Clock: 'Uhr', Colors: 'Farben', Desktop: 'Layout', Stickers: 'Sticker', Lyrics: 'Songtext', General: 'Allgemein' },
  },
  pt: {
    locale: 'pt-BR',
    continuePlaying: 'A seguir',
    upNext: 'Próximas',
    searchShort: 'Buscar',
    videoWallpaper: 'Vídeo',
    queue: 'Fila',
    settings: 'Configurações do Cadence',
    clearDeskActive: 'Mesa limpa · Clique ou pressione Esc para voltar',
    nowPlaying: 'Tocando agora',
    findLyrics: 'Buscar letra',
    tabs: { Themes: 'Temas', Light: 'Luz', Video: 'Vídeo', Clock: 'Relógio', Colors: 'Cores', Desktop: 'Layout', Stickers: 'Adesivos', Lyrics: 'Letras', General: 'Geral' },
  },
  ja: {
    locale: 'ja-JP',
    continuePlaying: '次に再生',
    upNext: '次の曲',
    searchShort: '検索',
    videoWallpaper: 'ビデオ',
    queue: 'キュー',
    settings: 'Cadence 設定',
    clearDeskActive: 'クリアデスク · クリックまたはEscで戻る',
    nowPlaying: '再生中',
    findLyrics: '歌詞を検索',
    tabs: { Themes: 'テーマ', Light: 'ライト', Video: 'ビデオ', Clock: '時計', Colors: 'カラー', Desktop: 'レイアウト', Stickers: 'ステッカー', Lyrics: '歌詞', General: '一般' },
  },
  ko: {
    locale: 'ko-KR',
    continuePlaying: '다음 재생',
    upNext: '다음 곡',
    searchShort: '검색',
    videoWallpaper: '비디오',
    queue: '대기열',
    settings: 'Cadence 설정',
    clearDeskActive: '클리어 데스크 · 클릭하거나 Esc를 눌러 복귀',
    nowPlaying: '재생 중',
    findLyrics: '가사 찾기',
    tabs: { Themes: '테마', Light: '라이트', Video: '비디오', Clock: '시계', Colors: '색상', Desktop: '레이아웃', Stickers: '스티커', Lyrics: '가사', General: '일반' },
  },
  zh: {
    locale: 'zh-CN',
    continuePlaying: '继续播放',
    upNext: '接下来',
    searchShort: '搜索',
    videoWallpaper: '视频',
    queue: '队列',
    settings: 'Cadence 设置',
    clearDeskActive: '极简桌面 · 点击任意处或按 Esc 返回',
    nowPlaying: '正在播放',
    findLyrics: '查找歌词',
    tabs: { Themes: '主题', Light: '光效', Video: '视频', Clock: '时钟', Colors: '颜色', Desktop: '布局', Stickers: '贴纸', Lyrics: '歌词', General: '通用' },
  },
  tr: {
    locale: 'tr-TR',
    continuePlaying: 'Sıradaki Parçalar',
    upNext: 'Sıradaki',
    searchShort: 'Ara',
    videoWallpaper: 'Video',
    queue: 'Sıra',
    settings: 'Cadence Ayarları',
    clearDeskActive: 'Temiz Masa · Dönmek için tıklayın veya Esc basın',
    nowPlaying: 'Şimdi Çalıyor',
    findLyrics: 'Sözleri Bul',
    tabs: { Themes: 'Temalar', Light: 'Işık', Video: 'Video', Clock: 'Saat', Colors: 'Renkler', Desktop: 'Düzen', Stickers: 'Çıkartma', Lyrics: 'Sözler', General: 'Genel' },
  },
};

const SOURCE_LABELS: Record<MusicSource, string> = {
  all: 'All Platforms',
  youtube: 'YouTube Music',
  deezer: 'Deezer',
  spotify: 'Spotify',
  apple: 'Apple Music',
  soundcloud: 'SoundCloud',
  amazon: 'Amazon Music',
  local: 'Local Library',
  library: 'Built-in Studio',
};

export function getStrings(lang: AppLanguage): UiStrings {
  return DICT[lang] ?? DICT.en;
}

export function formatSourceLabel(source: MusicSource): string {
  return SOURCE_LABELS[source] ?? 'Library';
}
