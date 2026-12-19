export type Adm4Entry = {
  name: string;
  lat: number;
  lng: number;
  adm4: string;
};

export const MAX_ADM4_DISTANCE_KM = 60;

const EARTH_RADIUS_KM = 6371;

/**
 * Lightweight curated dataset of Indonesian city/regency and key Jabodetabek
 * subdistrict ADM4 codes for BMKG public weather forecast API.
 */
export const INDONESIA_ADM4_DATASET: readonly Adm4Entry[] = [
  // Jakarta Pusat
  { name: "Gambir, Jakarta Pusat", lat: -6.1754, lng: 106.8272, adm4: "31.71.01.1001" },
  { name: "Kemayoran, Jakarta Pusat", lat: -6.1612, lng: 106.8495, adm4: "31.71.03.1001" },
  { name: "Menteng, Jakarta Pusat", lat: -6.1944, lng: 106.8294, adm4: "31.71.06.1001" },

  // Jakarta Utara
  { name: "Tanjung Priok, Jakarta Utara", lat: -6.132, lng: 106.8715, adm4: "31.72.02.1001" },
  { name: "Kelapa Gading, Jakarta Utara", lat: -6.1574, lng: 106.9056, adm4: "31.72.06.1001" },

  // Jakarta Barat
  { name: "Cengkareng, Jakarta Barat", lat: -6.1489, lng: 106.7347, adm4: "31.73.01.1001" },
  { name: "Grogol Petamburan, Jakarta Barat", lat: -6.1667, lng: 106.787, adm4: "31.73.02.1001" },
  { name: "Kebon Jeruk, Jakarta Barat", lat: -6.1897, lng: 106.7686, adm4: "31.73.05.1001" },

  // Jakarta Selatan
  { name: "Tebet, Jakarta Selatan", lat: -6.23, lng: 106.851, adm4: "31.74.01.1001" },
  { name: "Setiabudi, Jakarta Selatan", lat: -6.2109, lng: 106.8286, adm4: "31.74.02.1001" },
  { name: "Mampang Prapatan, Jakarta Selatan", lat: -6.25, lng: 106.8214, adm4: "31.74.03.1001" },
  { name: "Cilandak, Jakarta Selatan", lat: -6.2909, lng: 106.7989, adm4: "31.74.06.1001" },
  { name: "Kebayoran Baru, Jakarta Selatan", lat: -6.2349, lng: 106.8058, adm4: "31.74.07.1001" },

  // Jakarta Timur
  { name: "Matraman, Jakarta Timur", lat: -6.2116, lng: 106.8617, adm4: "31.75.01.1001" },
  { name: "Jatinegara, Jakarta Timur", lat: -6.225, lng: 106.8698, adm4: "31.75.03.1001" },
  { name: "Kramat Jati, Jakarta Timur", lat: -6.2719, lng: 106.8669, adm4: "31.75.04.1001" },
  { name: "Pasar Rebo, Jakarta Timur", lat: -6.3422, lng: 106.8576, adm4: "31.75.05.1001" },
  { name: "Cakung, Jakarta Timur", lat: -6.1856, lng: 106.939, adm4: "31.75.06.1001" },
  { name: "Duren Sawit, Jakarta Timur", lat: -6.2342, lng: 106.9125, adm4: "31.75.07.1001" },
  { name: "Ciracas, Jakarta Timur", lat: -6.3227, lng: 106.8732, adm4: "31.75.09.1001" },
  { name: "Cipayung, Jakarta Timur", lat: -6.3282, lng: 106.9041, adm4: "31.75.10.1001" },

  // Bodetabek
  { name: "Bekasi Timur, Kota Bekasi", lat: -6.2465, lng: 107.011, adm4: "32.75.01.1001" },
  { name: "Bekasi Barat, Kota Bekasi", lat: -6.2349, lng: 106.9722, adm4: "32.75.02.1001" },
  { name: "Pondok Gede, Kota Bekasi", lat: -6.274, lng: 106.9175, adm4: "32.75.08.1001" },
  { name: "Cikarang Utara, Kab. Bekasi", lat: -6.2615, lng: 107.152, adm4: "32.16.09.2001" },
  { name: "Pancoran Mas, Kota Depok", lat: -6.3949, lng: 106.8224, adm4: "32.76.01.1001" },
  { name: "Cimanggis, Kota Depok", lat: -6.3671, lng: 106.8856, adm4: "32.76.02.1001" },
  { name: "Beji, Kota Depok", lat: -6.3647, lng: 106.8256, adm4: "32.76.06.1001" },
  { name: "Bogor Tengah, Kota Bogor", lat: -6.5944, lng: 106.795, adm4: "32.71.03.1001" },
  { name: "Cibinong, Kab. Bogor", lat: -6.4819, lng: 106.8542, adm4: "32.01.01.1001" },
  { name: "Tangerang, Kota Tangerang", lat: -6.1783, lng: 106.6319, adm4: "36.71.01.1001" },
  { name: "Serpong, Tangerang Selatan", lat: -6.3105, lng: 106.6887, adm4: "36.74.01.1001" },
  { name: "Ciputat, Tangerang Selatan", lat: -6.3125, lng: 106.746, adm4: "36.74.04.1001" },

  // Jawa & Bali
  { name: "Kota Serang", lat: -6.1149, lng: 106.1502, adm4: "36.73.01.1001" },
  { name: "Kota Bandung", lat: -6.9175, lng: 107.6191, adm4: "32.73.09.1001" },
  { name: "Kota Cirebon", lat: -6.7063, lng: 108.557, adm4: "32.74.01.1001" },
  { name: "Kota Semarang", lat: -6.9667, lng: 110.4167, adm4: "33.74.01.1001" },
  { name: "Kota Surakarta", lat: -7.5666, lng: 110.8166, adm4: "33.72.01.1001" },
  { name: "Kota Yogyakarta", lat: -7.7956, lng: 110.3695, adm4: "34.71.04.1001" },
  { name: "Kota Surabaya", lat: -7.2575, lng: 112.7521, adm4: "35.78.07.1001" },
  { name: "Kota Malang", lat: -7.9666, lng: 112.6326, adm4: "35.73.01.1001" },
  { name: "Kota Denpasar", lat: -8.6705, lng: 115.2126, adm4: "51.71.03.1001" },
  { name: "Kota Mataram", lat: -8.5833, lng: 116.1167, adm4: "52.71.02.1001" },

  // Sumatera
  { name: "Kota Medan", lat: 3.5952, lng: 98.6722, adm4: "12.71.17.1001" },
  { name: "Kota Padang", lat: -0.9471, lng: 100.4172, adm4: "13.71.01.1001" },
  { name: "Kota Pekanbaru", lat: 0.5071, lng: 101.4478, adm4: "14.71.01.1001" },
  { name: "Kota Batam", lat: 1.0456, lng: 104.0305, adm4: "21.71.10.1001" },
  { name: "Kota Palembang", lat: -2.9761, lng: 104.7754, adm4: "16.71.01.1001" },
  { name: "Kota Bandar Lampung", lat: -5.3971, lng: 105.2668, adm4: "18.71.06.1001" },

  // Kalimantan, Sulawesi, Maluku, Papua
  { name: "Kota Pontianak", lat: -0.0263, lng: 109.3425, adm4: "61.71.01.1001" },
  { name: "Kota Banjarmasin", lat: -3.3194, lng: 114.5908, adm4: "63.71.05.1001" },
  { name: "Kota Balikpapan", lat: -1.2379, lng: 116.8529, adm4: "64.71.06.1001" },
  { name: "Kota Samarinda", lat: -0.5022, lng: 117.1536, adm4: "64.72.09.1001" },
  { name: "Kota Makassar", lat: -5.1477, lng: 119.4327, adm4: "73.71.01.1001" },
  { name: "Kota Manado", lat: 1.4748, lng: 124.8421, adm4: "71.71.06.1001" },
  { name: "Kota Ambon", lat: -3.6954, lng: 128.1814, adm4: "81.71.02.1001" },
  { name: "Kota Jayapura", lat: -2.5916, lng: 140.669, adm4: "91.71.02.1001" },
];

function calculateDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

/**
 * Finds the nearest Indonesian ADM4 region within maxDistanceKm (default 60 km).
 * Returns null if coordinates are outside coverage / too far away.
 */
export function findNearestAdm4(
  lat: number,
  lng: number,
  maxDistanceKm: number = MAX_ADM4_DISTANCE_KM,
): Adm4Entry | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return null;
  }

  let best: Adm4Entry | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;

  for (const entry of INDONESIA_ADM4_DATASET) {
    const distance = calculateDistanceKm(lat, lng, entry.lat, entry.lng);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = entry;
    }
  }

  if (!best || bestDistance > maxDistanceKm) {
    return null;
  }

  return best;
}
