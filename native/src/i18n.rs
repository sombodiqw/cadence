//! Compile-time static i18n lookup tables for all 9 languages (0 heap bytes in `.rdata`).

use crate::model::AppLanguage;

#[derive(Debug, Clone, Copy)]
pub struct UiStrings {
    pub locale: &'static str,
    pub continue_playing: &'static str,
    pub up_next: &'static str,
    pub search_short: &'static str,
    pub video_wallpaper: &'static str,
    pub queue: &'static str,
    pub settings: &'static str,
    pub clear_desk_active: &'static str,
    pub now_playing: &'static str,
    pub find_lyrics: &'static str,
    pub tabs: [&'static str; 9],
}

pub const SETTINGS_TAB_COUNT: usize = 9;

static EN: UiStrings = UiStrings {
    locale: "en-US",
    continue_playing: "Continue Playing",
    up_next: "Up next",
    search_short: "Search",
    video_wallpaper: "Video",
    queue: "Queue",
    settings: "Cadence Studio Settings",
    clear_desk_active: "Clear Desk active · Click anywhere or press Esc to return",
    now_playing: "Now Playing",
    find_lyrics: "Find Lyrics",
    tabs: ["Themes", "Light", "Video", "Clock", "Colors", "Desktop", "Stickers", "Lyrics", "General"],
};

static ES: UiStrings = UiStrings {
    locale: "es-ES",
    continue_playing: "Seguir escuchando",
    up_next: "A continuación",
    search_short: "Buscar",
    video_wallpaper: "Video",
    queue: "Cola",
    settings: "Ajustes de Cadence",
    clear_desk_active: "Escritorio limpio · Haz clic o pulsa Esc para volver",
    now_playing: "Reproduciendo",
    find_lyrics: "Buscar letras",
    tabs: ["Temas", "Luz", "Video", "Reloj", "Colores", "Diseño", "Stickers", "Letras", "General"],
};

static FR: UiStrings = UiStrings {
    locale: "fr-FR",
    continue_playing: "À suivre",
    up_next: "Suivant",
    search_short: "Rechercher",
    video_wallpaper: "Vidéo",
    queue: "File",
    settings: "Paramètres Cadence",
    clear_desk_active: "Bureau épuré · Cliquez ou appuyez sur Échap",
    now_playing: "En lecture",
    find_lyrics: "Trouver paroles",
    tabs: ["Thèmes", "Lumière", "Vidéo", "Horloge", "Couleurs", "Lecteur", "Stickers", "Paroles", "Général"],
};

static DE: UiStrings = UiStrings {
    locale: "de-DE",
    continue_playing: "Nächste Titel",
    up_next: "Als Nächstes",
    search_short: "Suchen",
    video_wallpaper: "Video",
    queue: "Warteschlange",
    settings: "Cadence Einstellungen",
    clear_desk_active: "Freier Desktop · Klicken oder Esc drücken",
    now_playing: "Läuft gerade",
    find_lyrics: "Songtext laden",
    tabs: ["Designs", "Licht", "Video", "Uhr", "Farben", "Layout", "Sticker", "Songtext", "Allgemein"],
};

static PT: UiStrings = UiStrings {
    locale: "pt-BR",
    continue_playing: "A seguir",
    up_next: "Próximas",
    search_short: "Buscar",
    video_wallpaper: "Vídeo",
    queue: "Fila",
    settings: "Configurações do Cadence",
    clear_desk_active: "Mesa limpa · Clique ou pressione Esc para voltar",
    now_playing: "Tocando agora",
    find_lyrics: "Buscar letra",
    tabs: ["Temas", "Luz", "Vídeo", "Relógio", "Cores", "Layout", "Adesivos", "Letras", "Geral"],
};

static JA: UiStrings = UiStrings {
    locale: "ja-JP",
    continue_playing: "次に再生",
    up_next: "次の曲",
    search_short: "検索",
    video_wallpaper: "ビデオ",
    queue: "キュー",
    settings: "Cadence 設定",
    clear_desk_active: "クリアデスク · クリックまたはEscで戻る",
    now_playing: "再生中",
    find_lyrics: "歌詞を検索",
    tabs: ["テーマ", "ライト", "ビデオ", "時計", "カラー", "レイアウト", "ステッカー", "歌詞", "一般"],
};

static KO: UiStrings = UiStrings {
    locale: "ko-KR",
    continue_playing: "다음 재생",
    up_next: "다음 곡",
    search_short: "검색",
    video_wallpaper: "비디오",
    queue: "대기열",
    settings: "Cadence 설정",
    clear_desk_active: "클리어 데스크 · 클릭하거나 Esc를 눌러 복귀",
    now_playing: "재생 중",
    find_lyrics: "가사 찾기",
    tabs: ["테마", "라이트", "비디오", "시계", "색상", "레이아웃", "스티커", "가사", "일반"],
};

static ZH: UiStrings = UiStrings {
    locale: "zh-CN",
    continue_playing: "继续播放",
    up_next: "接下来",
    search_short: "搜索",
    video_wallpaper: "视频",
    queue: "队列",
    settings: "Cadence 设置",
    clear_desk_active: "极简桌面 · 点击任意处或按 Esc 返回",
    now_playing: "正在播放",
    find_lyrics: "查找歌词",
    tabs: ["主题", "光效", "视频", "时钟", "颜色", "布局", "贴纸", "歌词", "通用"],
};

static TR: UiStrings = UiStrings {
    locale: "tr-TR",
    continue_playing: "Sıradaki Parçalar",
    up_next: "Sıradaki",
    search_short: "Ara",
    video_wallpaper: "Video",
    queue: "Sıra",
    settings: "Cadence Ayarları",
    clear_desk_active: "Temiz Masa · Dönmek için tıklayın veya Esc basın",
    now_playing: "Şimdi Çalıyor",
    find_lyrics: "Sözleri Bul",
    tabs: ["Temalar", "Işık", "Video", "Saat", "Renkler", "Düzen", "Çıkartma", "Sözler", "Genel"],
};

pub fn get_strings(lang: AppLanguage) -> &'static UiStrings {
    match lang {
        AppLanguage::En => &EN,
        AppLanguage::Es => &ES,
        AppLanguage::Fr => &FR,
        AppLanguage::De => &DE,
        AppLanguage::Pt => &PT,
        AppLanguage::Ja => &JA,
        AppLanguage::Ko => &KO,
        AppLanguage::Zh => &ZH,
        AppLanguage::Tr => &TR,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn all_nine_languages_have_nine_settings_tabs() {
        for lang in AppLanguage::ALL {
            let s = get_strings(lang);
            assert!(!s.now_playing.is_empty());
            assert_eq!(s.tabs.len(), 9);
            assert!(s.tabs.iter().all(|t| !t.is_empty()));
        }
    }
}
