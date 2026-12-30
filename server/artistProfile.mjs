/**
 * Universal artist discography & album tracklist fetcher (zero-auth).
 * Primary: Deezer public API (structured record_type: album | ep | single | compile,
 * high-res artist portraits, fan counts, full album tracklists, related artists, feats).
 * Fallback 1: Apple/iTunes Search & Lookup API (for artists missing on Deezer).
 * Fallback 2: Optional YouTube search callback (for YouTube-only underground artists).
 */

const CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHE_ENTRIES = 80;
const artistCache = new Map();
const albumCache = new Map();

function getCached(cache, key) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > CACHE_TTL_MS) {
    cache.delete(key);
    return null;
  }
  return hit.value;
}

function setCached(cache, key, value) {
  if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) cache.delete(oldestKey);
  }
  cache.set(key, { at: Date.now(), value });
}

function proxyThumb(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  if (rawUrl.startsWith('/api/thumb?')) return rawUrl;
  return `/api/thumb?url=${encodeURIComponent(rawUrl)}`;
}

function pickDeezerArtistImage(a) {
  const candidates = [a?.picture_xl, a?.picture_big, a?.picture_medium, a?.picture];
  for (const url of candidates) {
    if (typeof url === 'string' && url.startsWith('http') && !/\/images\/artist\/\/+/i.test(url)) {
      return proxyThumb(url);
    }
  }
  return '';
}

export function normalizeArtistName(name) {
  return String(name ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s*-\s*topic$/i, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function extractPrimaryArtistName(artistField) {
  const raw = String(artistField ?? '').trim();
  if (!raw) return '';
  return raw
    .split(/\s*(?:,|&|\bx\b|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b|\bwith\b|\bprod\.?\b)\s*/i)[0]
    .replace(/\s*-\s*topic$/i, '')
    .trim();
}

export function classifyReleaseType(recordType, title, trackCount) {
  const rt = String(recordType ?? '').toLowerCase().trim();
  const cleanTitle = String(title ?? '');
  if (rt === 'ep' || /\s*-\s*ep\s*$/i.test(cleanTitle) || /\(ep\)/i.test(cleanTitle)) {
    return 'ep';
  }
  if (rt === 'single' || /\s*-\s*single\s*$/i.test(cleanTitle)) {
    return 'single';
  }
  if (rt === 'album' || rt === 'compile' || rt === 'compilation') {
    return 'album';
  }
  if (typeof trackCount === 'number') {
    if (trackCount <= 2) return 'single';
    if (trackCount <= 6) return 'ep';
    return 'album';
  }
  return 'single';
}

function parseYear(dateStr) {
  const m = /^(\d{4})/.exec(String(dateStr ?? ''));
  return m ? parseInt(m[1], 10) : new Date().getFullYear();
}

async function fetchJson(url, timeoutMs = 8000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        'Accept-Language': 'en-US,en;q=0.9,ro;q=0.8',
      },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function scoreArtistMatch(candidateName, queryName, fans = 0) {
  const c = normalizeArtistName(candidateName);
  const q = normalizeArtistName(queryName);
  if (!c || !q) return 0;
  let score = 0;
  if (c === q) score += 1000;
  else if (c.startsWith(q) || q.startsWith(c)) score += 450;
  else if (c.includes(q) || q.includes(c)) score += 200;
  score += Math.min(250, Math.log10(Math.max(1, Number(fans) || 1)) * 40);
  return score;
}

export async function searchArtistsRaw(query, limit = 4) {
  const trimmed = String(query ?? '').trim();
  if (trimmed.length < 2) return [];

  const dzData = await fetchJson(
    `https://api.deezer.com/search/artist?q=${encodeURIComponent(trimmed)}&limit=${Math.max(limit * 2, 6)}`,
  );
  const dzRows = Array.isArray(dzData?.data) ? dzData.data : [];
  if (dzRows.length > 0) {
    const ranked = [...dzRows]
      .sort((a, b) => scoreArtistMatch(b.name, trimmed, b.nb_fan) - scoreArtistMatch(a.name, trimmed, a.nb_fan))
      .slice(0, limit);
    return ranked.map((a) => ({
      id: String(a.id),
      name: String(a.name ?? '').trim(),
      imageUrl: pickDeezerArtistImage(a),
      fans: Number(a.nb_fan) || 0,
      albumsCount: Number(a.nb_album) || 0,
      source: 'deezer',
    }));
  }

  // Fallback to Apple / iTunes Music Artist search
  const itData = await fetchJson(
    `https://itunes.apple.com/search?term=${encodeURIComponent(trimmed)}&media=music&entity=musicArtist&limit=${limit}`,
  );
  const itRows = Array.isArray(itData?.results) ? itData.results : [];
  return itRows
    .filter((a) => a.artistId && a.artistName)
    .slice(0, limit)
    .map((a) => ({
      id: String(a.artistId),
      name: String(a.artistName).trim(),
      imageUrl: '',
      fans: 0,
      albumsCount: 0,
      genre: a.primaryGenreName ? String(a.primaryGenreName) : undefined,
      source: 'apple',
    }));
}

function mapDeezerTrack(t, fallbackAlbum) {
  const rawCover =
    t.album?.cover_big ||
    t.album?.cover_medium ||
    fallbackAlbum?.rawCover ||
    '';
  const contributors = Array.isArray(t.contributors)
    ? t.contributors.map((c) => c?.name).filter(Boolean)
    : [];
  const primaryArtist = String(t.artist?.name ?? fallbackAlbum?.artist ?? 'Unknown Artist').trim();
  const displayArtist =
    contributors.length > 1
      ? contributors.join(', ')
      : primaryArtist;
  const releaseDate = t.release_date || fallbackAlbum?.releaseDate || '';
  return {
    id: `dz-full-${t.id}`,
    title: String(t.title ?? 'Untitled').trim(),
    artist: displayArtist,
    album: String(t.album?.title ?? fallbackAlbum?.title ?? 'Single').trim(),
    year: parseYear(releaseDate),
    durationSec: Number(t.duration) > 0 ? Number(t.duration) : 180,
    coverUrl: rawCover ? proxyThumb(rawCover) : (fallbackAlbum?.coverUrl || ''),
    source: 'deezer',
    externalUrl: t.link || undefined,
    isPreview: false,
    explicit: Boolean(t.explicit_lyrics),
  };
}

function dedupeReleases(releases) {
  const seen = new Map();
  for (const rel of releases) {
    const key = `${rel.recordType}::${normalizeArtistName(rel.title)}`;
    const existing = seen.get(key);
    if (!existing) {
      seen.set(key, rel);
    } else if (!existing.explicit && rel.explicit) {
      seen.set(key, rel);
    }
  }
  return Array.from(seen.values()).sort((a, b) =>
    String(b.releaseDate || '').localeCompare(String(a.releaseDate || '')),
  );
}

function dedupeTracks(tracks) {
  const seen = new Set();
  const out = [];
  for (const t of tracks) {
    const key = `${normalizeArtistName(t.artist)}::${normalizeArtistName(t.title)}`;
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  return out;
}

async function fetchDeezerArtistProfile(artistObj) {
  const artistId = String(artistObj.id);
  const artistName = String(artistObj.name).trim();
  const normArtist = normalizeArtistName(artistName);

  const [topRes, albumsPage1, featsQuoted, featsKeyword, relatedRes] = await Promise.all([
    fetchJson(`https://api.deezer.com/artist/${artistId}/top?limit=50`),
    fetchJson(`https://api.deezer.com/artist/${artistId}/albums?limit=100`),
    fetchJson(`https://api.deezer.com/search/track?q=${encodeURIComponent(`"${artistName}"`)}&limit=60`),
    fetchJson(`https://api.deezer.com/search/track?q=${encodeURIComponent(`${artistName} feat`)}&limit=35`),
    fetchJson(`https://api.deezer.com/artist/${artistId}/related?limit=10`),
  ]);

  let rawAlbums = Array.isArray(albumsPage1?.data) ? [...albumsPage1.data] : [];
  if (albumsPage1?.next) {
    const albumsPage2 = await fetchJson(albumsPage1.next);
    if (Array.isArray(albumsPage2?.data)) {
      rawAlbums = rawAlbums.concat(albumsPage2.data);
    }
  }

  const topTracks = dedupeTracks(
    (Array.isArray(topRes?.data) ? topRes.data : []).map((t) => mapDeezerTrack(t)),
  );

  const allReleases = rawAlbums
    .filter((al) => al?.id && al?.title)
    .map((al) => {
      const recordType = classifyReleaseType(al.record_type, al.title);
      return {
        id: String(al.id),
        title: String(al.title).trim(),
        artist: artistName,
        coverUrl: proxyThumb(al.cover_big || al.cover_medium || al.cover || ''),
        releaseDate: String(al.release_date ?? ''),
        year: parseYear(al.release_date),
        recordType,
        explicit: Boolean(al.explicit_lyrics),
        source: 'deezer',
      };
    });

  const albums = dedupeReleases(allReleases.filter((r) => r.recordType === 'album'));
  const eps = dedupeReleases(allReleases.filter((r) => r.recordType === 'ep'));
  const singles = dedupeReleases(allReleases.filter((r) => r.recordType === 'single'));

  // Feats & appearances: tracks credited to another primary artist where this artist is featured/included
  const featCandidates = [
    ...(Array.isArray(featsQuoted?.data) ? featsQuoted.data : []),
    ...(Array.isArray(featsKeyword?.data) ? featsKeyword.data : []),
  ];
  const featTracksRaw = [];
  for (const t of featCandidates) {
    if (!t?.id || !t?.title) continue;
    const primaryId = String(t.artist?.id ?? '');
    if (primaryId === artistId) continue;
    const primaryNorm = normalizeArtistName(t.artist?.name ?? '');
    if (primaryNorm === normArtist) continue;
    featTracksRaw.push(mapDeezerTrack(t));
  }
  const feats = dedupeTracks(featTracksRaw).slice(0, 50);

  const relatedArtists = (Array.isArray(relatedRes?.data) ? relatedRes.data : [])
    .slice(0, 8)
    .map((r) => ({
      id: String(r.id),
      name: String(r.name ?? '').trim(),
      imageUrl: pickDeezerArtistImage(r),
      fans: Number(r.nb_fan) || 0,
      source: 'deezer',
    }));

  const artistImage =
    pickDeezerArtistImage(artistObj) ||
    albums[0]?.coverUrl ||
    eps[0]?.coverUrl ||
    singles[0]?.coverUrl ||
    topTracks[0]?.coverUrl ||
    '';

  return {
    artist: {
      id: artistId,
      name: artistName,
      imageUrl: artistImage,
      fans: Number(artistObj.nb_fan) || 0,
      albumsCount: albums.length + eps.length + singles.length || Number(artistObj.nb_album) || 0,
      source: 'deezer',
    },
    topTracks,
    albums,
    eps,
    singles,
    feats,
    relatedArtists,
  };
}

async function fetchAppleArtistProfile(name, explicitId) {
  let artistId = explicitId;
  let artistName = name;
  let genre;

  if (!artistId) {
    const search = await fetchJson(
      `https://itunes.apple.com/search?term=${encodeURIComponent(name)}&media=music&entity=musicArtist&limit=5`,
    );
    const rows = Array.isArray(search?.results) ? search.results : [];
    if (rows.length === 0) return null;
    rows.sort((a, b) => scoreArtistMatch(b.artistName, name) - scoreArtistMatch(a.artistName, name));
    artistId = String(rows[0].artistId);
    artistName = String(rows[0].artistName || name).trim();
    genre = rows[0].primaryGenreName;
  }

  const [albumLookup, songLookup, featSearch] = await Promise.all([
    fetchJson(`https://itunes.apple.com/lookup?id=${encodeURIComponent(artistId)}&entity=album&limit=150`),
    fetchJson(`https://itunes.apple.com/lookup?id=${encodeURIComponent(artistId)}&entity=song&limit=50`),
    fetchJson(`https://itunes.apple.com/search?term=${encodeURIComponent(artistName)}&media=music&entity=song&limit=50`),
  ]);

  const normArtist = normalizeArtistName(artistName);
  const albumRows = (Array.isArray(albumLookup?.results) ? albumLookup.results : []).filter(
    (r) => r.wrapperType === 'collection' && r.collectionId && r.collectionName,
  );

  const releases = albumRows.map((al) => {
    const rawCover = String(al.artworkUrl100 ?? '').replace(/100x100bb/i, '600x600bb');
    const recordType = classifyReleaseType(al.collectionType, al.collectionName, al.trackCount);
    return {
      id: String(al.collectionId),
      title: String(al.collectionName)
        .replace(/\s*-\s*(?:EP|Single)\s*$/i, '')
        .trim(),
      artist: String(al.artistName || artistName).trim(),
      coverUrl: rawCover ? proxyThumb(rawCover) : '',
      releaseDate: String(al.releaseDate ?? '').slice(0, 10),
      year: parseYear(al.releaseDate),
      recordType,
      trackCount: Number(al.trackCount) || undefined,
      source: 'apple',
    };
  });

  const albums = dedupeReleases(releases.filter((r) => r.recordType === 'album'));
  const eps = dedupeReleases(releases.filter((r) => r.recordType === 'ep'));
  const singles = dedupeReleases(releases.filter((r) => r.recordType === 'single'));

  const mapItunesTrack = (t) => {
    const rawCover = String(t.artworkUrl100 ?? '').replace(/100x100bb/i, '600x600bb');
    return {
      id: `am-full-${t.trackId}`,
      title: String(t.trackName ?? 'Untitled').trim(),
      artist: String(t.artistName ?? artistName).trim(),
      album: String(t.collectionName ?? 'Single').trim(),
      year: parseYear(t.releaseDate),
      durationSec: t.trackTimeMillis ? Math.round(Number(t.trackTimeMillis) / 1000) : 180,
      coverUrl: rawCover ? proxyThumb(rawCover) : '',
      source: 'apple',
      externalUrl: t.trackViewUrl || undefined,
      isPreview: false,
    };
  };

  const topTracks = dedupeTracks(
    (Array.isArray(songLookup?.results) ? songLookup.results : [])
      .filter((r) => r.wrapperType === 'track' && r.trackId && r.trackName)
      .map(mapItunesTrack),
  );

  const feats = dedupeTracks(
    (Array.isArray(featSearch?.results) ? featSearch.results : [])
      .filter((r) => {
        if (!r.trackId || !r.trackName) return false;
        const primary = normalizeArtistName(r.artistName ?? '');
        const titleNorm = normalizeArtistName(r.trackName ?? '');
        return (
          primary !== normArtist &&
          (primary.includes(normArtist) || titleNorm.includes(normArtist))
        );
      })
      .map(mapItunesTrack),
  );

  const fallbackAvatar = albums[0]?.coverUrl || eps[0]?.coverUrl || singles[0]?.coverUrl || topTracks[0]?.coverUrl || '';

  return {
    artist: {
      id: artistId,
      name: artistName,
      imageUrl: fallbackAvatar,
      fans: 0,
      albumsCount: albums.length + eps.length + singles.length,
      genre,
      source: 'apple',
    },
    topTracks,
    albums,
    eps,
    singles,
    feats,
    relatedArtists: [],
  };
}

export async function fetchArtistProfile({ name, id, source, fallbackYouTubeSearch }) {
  const cleanName = extractPrimaryArtistName(name || '');
  const cacheKey = `${source || 'auto'}::${id || normalizeArtistName(cleanName || name || '')}`;
  const cached = getCached(artistCache, cacheKey);
  if (cached) return cached;

  let profile = null;

  // 1. Deezer direct by ID
  if (id && (!source || source === 'deezer')) {
    const artistObj = await fetchJson(`https://api.deezer.com/artist/${encodeURIComponent(id)}`);
    if (artistObj?.id && artistObj?.name) {
      profile = await fetchDeezerArtistProfile(artistObj);
    }
  }

  // 2. Deezer search by artist name
  if (!profile && source !== 'apple' && cleanName) {
    const search = await fetchJson(
      `https://api.deezer.com/search/artist?q=${encodeURIComponent(cleanName)}&limit=5`,
    );
    const rows = Array.isArray(search?.data) ? search.data : [];
    if (rows.length > 0) {
      rows.sort(
        (a, b) => scoreArtistMatch(b.name, cleanName, b.nb_fan) - scoreArtistMatch(a.name, cleanName, a.nb_fan),
      );
      profile = await fetchDeezerArtistProfile(rows[0]);
    }
  }

  // 3. Apple / iTunes fallback
  if (!profile && (cleanName || id)) {
    profile = await fetchAppleArtistProfile(cleanName || name || '', source === 'apple' ? id : undefined);
  }

  // 4. YouTube-only underground artist fallback
  if (!profile && cleanName && typeof fallbackYouTubeSearch === 'function') {
    const ytTracks = await fallbackYouTubeSearch(cleanName, 24).catch(() => []);
    if (ytTracks.length > 0) {
      const norm = normalizeArtistName(cleanName);
      const topTracks = [];
      const feats = [];
      for (const t of ytTracks) {
        const p = normalizeArtistName(extractPrimaryArtistName(t.artist));
        if (p === norm || p.includes(norm)) topTracks.push(t);
        else feats.push(t);
      }
      profile = {
        artist: {
          id: `yt-artist-${norm}`,
          name: cleanName,
          imageUrl: ytTracks[0]?.coverUrl || '',
          fans: 0,
          albumsCount: 0,
          source: 'youtube',
        },
        topTracks: topTracks.length > 0 ? topTracks : ytTracks,
        albums: [],
        eps: [],
        singles: [],
        feats,
        relatedArtists: [],
      };
    }
  }

  if (profile) {
    setCached(artistCache, cacheKey, profile);
  }
  return profile;
}

export async function fetchAlbumTracks({ id, source = 'deezer' }) {
  const cleanId = String(id ?? '').trim();
  if (!cleanId) return null;

  const cacheKey = `${source}::${cleanId}`;
  const cached = getCached(albumCache, cacheKey);
  if (cached) return cached;

  let result = null;

  if (source === 'deezer') {
    const data = await fetchJson(`https://api.deezer.com/album/${encodeURIComponent(cleanId)}`);
    if (data?.id && data?.title) {
      const rawCover = data.cover_xl || data.cover_big || data.cover_medium || '';
      const albumMeta = {
        id: String(data.id),
        title: String(data.title).trim(),
        artist: String(data.artist?.name ?? 'Unknown Artist').trim(),
        coverUrl: rawCover ? proxyThumb(rawCover) : '',
        rawCover,
        releaseDate: String(data.release_date ?? ''),
        year: parseYear(data.release_date),
        recordType: classifyReleaseType(data.record_type, data.title, data.nb_tracks),
        trackCount: Number(data.nb_tracks) || (data.tracks?.data?.length ?? 0),
        source: 'deezer',
      };
      const tracks = (Array.isArray(data.tracks?.data) ? data.tracks.data : []).map((t) =>
        mapDeezerTrack(t, albumMeta),
      );
      const { rawCover: _omit, ...publicAlbum } = albumMeta;
      result = { album: publicAlbum, tracks };
    }
  } else if (source === 'apple') {
    const data = await fetchJson(
      `https://itunes.apple.com/lookup?id=${encodeURIComponent(cleanId)}&entity=song&limit=100`,
    );
    const rows = Array.isArray(data?.results) ? data.results : [];
    const col = rows.find((r) => r.wrapperType === 'collection');
    if (col) {
      const rawCover = String(col.artworkUrl100 ?? '').replace(/100x100bb/i, '600x600bb');
      const albumMeta = {
        id: String(col.collectionId),
        title: String(col.collectionName ?? 'Album')
          .replace(/\s*-\s*(?:EP|Single)\s*$/i, '')
          .trim(),
        artist: String(col.artistName ?? 'Unknown Artist').trim(),
        coverUrl: rawCover ? proxyThumb(rawCover) : '',
        releaseDate: String(col.releaseDate ?? '').slice(0, 10),
        year: parseYear(col.releaseDate),
        recordType: classifyReleaseType(col.collectionType, col.collectionName, col.trackCount),
        trackCount: Number(col.trackCount) || 0,
        source: 'apple',
      };
      const tracks = rows
        .filter((r) => r.wrapperType === 'track' && r.trackId && r.trackName)
        .map((t) => ({
          id: `am-full-${t.trackId}`,
          title: String(t.trackName).trim(),
          artist: String(t.artistName ?? albumMeta.artist).trim(),
          album: albumMeta.title,
          year: albumMeta.year,
          durationSec: t.trackTimeMillis ? Math.round(Number(t.trackTimeMillis) / 1000) : 180,
          coverUrl: albumMeta.coverUrl,
          source: 'apple',
          externalUrl: t.trackViewUrl || undefined,
          isPreview: false,
        }));
      result = { album: albumMeta, tracks };
    }
  }

  if (result) {
    setCached(albumCache, cacheKey, result);
  }
  return result;
}
