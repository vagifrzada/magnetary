/** The forecast's own words for a WMO weather code (`conditionOf` in shared), as Azerbaijani. */
const AZ_CONDITIONS: Record<string, string> = {
  'Clear sky': 'Açıq səma',
  'Mostly clear': 'Əsasən açıq',
  'Partly cloudy': 'Qismən buludlu',
  Overcast: 'Tutqun',
  Fog: 'Duman',
  'Freezing fog': 'Şaxtalı duman',
  'Light drizzle': 'Zəif çiskin',
  Drizzle: 'Çiskin',
  'Heavy drizzle': 'Güclü çiskin',
  'Freezing drizzle': 'Dondurucu çiskin',
  'Light rain': 'Zəif yağış',
  Rain: 'Yağış',
  'Heavy rain': 'Güclü yağış',
  'Freezing rain': 'Dondurucu yağış',
  'Light snow': 'Zəif qar',
  Snow: 'Qar',
  'Heavy snow': 'Güclü qar',
  'Snow grains': 'Qar dənələri',
  'Light showers': 'Zəif leysan',
  Showers: 'Leysan',
  'Heavy showers': 'Güclü leysan',
  'Snow showers': 'Qar yağışı',
  'Heavy snow showers': 'Güclü qar yağışı',
  Thunderstorm: 'Ildırımlı yağış',
  'Thunderstorm with hail': 'Dolu ilə ildırımlı yağış',
  Cloudy: 'Buludlu',
};

const en = {
  title: 'Weather',
  onItsWay: 'Weather is on its way.',
  /** The condition the server named, in this language. */
  condition: (label: string) => label,
  summary: (feelsLike: string, high: string, low: string) => `Feels like ${feelsLike} · High ${high} · Low ${low}`,
  wind: 'Wind',
  windSpeed: (kmh: number) => `${kmh} km/h`,
  humidity: 'Humidity',
  chanceOfRain: 'Chance of rain',
  sunrise: 'Sunrise',
  sunset: 'Sunset',
  today: 'Today',
  updated: (hours: number) => `Updated ${hours} h ago`,
};

const az: typeof en = {
  title: 'Hava',
  onItsWay: 'Hava məlumatı yoldadır.',
  condition: (label) => AZ_CONDITIONS[label] ?? label,
  summary: (feelsLike, high, low) => `Hiss olunan ${feelsLike} · Ən yüksək ${high} · Ən aşağı ${low}`,
  wind: 'Külək',
  windSpeed: (kmh) => `${kmh} km/saat`,
  humidity: 'Rütubət',
  chanceOfRain: 'Yağış ehtimalı',
  sunrise: 'Gün doğuşu',
  sunset: 'Gün batışı',
  today: 'Bu gün',
  updated: (hours) => `${hours} saat əvvəl yenilənib`,
};

export const messages = { en, az };
