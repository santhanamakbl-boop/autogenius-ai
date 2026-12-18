import { getDatabase } from './database.js';

const ALL_IMAGE_TYPES = [
  'front',
  'rear',
  'side',
  'exterior',
  'interior',
  'dashboard',
  'seating',
  'boot',
  'detail',
];

function commonsEntry(fileName, imageType, caption, isPrimary = false) {
  const encoded = encodeURIComponent(fileName.replace(/ /g, '_'));
  return {
    image_url: `https://commons.wikimedia.org/wiki/Special:FilePath/${encoded}?width=960`,
    image_type: imageType,
    source_name: 'Wikimedia Commons',
    source_url: `https://commons.wikimedia.org/wiki/File:${encoded}`,
    license_information: 'Openly licensed on Wikimedia Commons (CC BY / CC BY-SA / Public Domain — see source_url for exact file attribution)',
    is_primary: isPrimary ? 1 : 0,
    verification_status: 'verified',
    caption,
  };
}

function unavailableEntry(imageType, vehicleName) {
  return {
    image_url: null,
    image_type: imageType,
    source_name: 'Unverified / Not Available',
    source_url: null,
    license_information: 'No verified open-license photograph available for this specific angle',
    is_primary: 0,
    verification_status: 'unavailable',
    caption: `${vehicleName} — verified ${imageType} photograph unavailable`,
  };
}

export const SEED_VEHICLES = [
  {
    slug: 'maruti-swift',
    name: 'Maruti Swift',
    manufacturer: 'Maruti Suzuki',
    model: 'Swift',
    generation: '3rd/4th Gen (India)',
    body_type: 'Hatchback',
    fuel_type: 'Petrol',
    transmission: 'Manual/AMT',
    price_lakh: 6.5,
    mileage_value: 24,
    mileage_unit: 'kmpl',
    seats: 5,
    tags: ['city', 'first', 'mileage'],
    highlights: [
      'Compact footprint suited to narrow urban streets and easy parking',
      'High claimed fuel efficiency (24 kmpl sample figure)',
      'Manual and AMT gearbox options for city commutes',
    ],
    safety_notes: 'Sample dataset does not store official BNCAP/GNCAP score; verify latest 2024 Swift safety ratings with Maruti Suzuki.',
    images: [
      commonsEntry('Suzuki_Swift_front-1.jpg', 'front', 'Suzuki Swift front exterior view', true),
      commonsEntry('Suzuki_Swift_rear-1.jpg', 'rear', 'Suzuki Swift rear exterior view'),
      commonsEntry('Maruti_Suzuki_Swift_4456.JPG', 'exterior', 'Maruti Suzuki Swift exterior view'),
      commonsEntry('Suzuki_Swift_HYBRID_MX_5MT_2023_JAPAN_Interior.jpg', 'interior', 'Suzuki Swift cabin & interior layout'),
      commonsEntry('Suzuki_Swift_Sport_interior.jpg', 'dashboard', 'Suzuki Swift dashboard and cockpit view'),
    ],
  },
  {
    slug: 'tata-punch',
    name: 'Tata Punch',
    manufacturer: 'Tata Motors',
    model: 'Punch',
    generation: '1st Gen (India)',
    body_type: 'Compact SUV',
    fuel_type: 'Petrol',
    transmission: 'Manual/AMT',
    price_lakh: 6.2,
    mileage_value: 20,
    mileage_unit: 'kmpl',
    seats: 5,
    tags: ['city', 'first', 'clearance'],
    highlights: [
      'Accessible entry price among compact SUVs (₹6.2 lakh sample)',
      'Upright seating and high ground clearance for rough city roads',
      'Available in Manual and AMT transmissions',
    ],
    safety_notes: 'Sample dataset notes Tata Punch is widely recognized for structural safety, though exact variant ratings should be confirmed from official Global NCAP records.',
    images: [
      commonsEntry('2021_Tata_Punch_Creative_(India)_front_view_01.png', 'front', '2021 Tata Punch Creative (India) front view', true),
      commonsEntry('2021_Tata_Punch_Creative_(India)_front_view_02.png', 'exterior', '2021 Tata Punch Creative (India) exterior quarter view'),
    ],
  },
  {
    slug: 'maruti-brezza',
    name: 'Maruti Brezza',
    manufacturer: 'Maruti Suzuki',
    model: 'Brezza',
    generation: '2nd Gen (2022–present, India)',
    body_type: 'Compact SUV',
    fuel_type: 'Petrol',
    transmission: 'Manual/Automatic',
    price_lakh: 8.5,
    mileage_value: 17,
    mileage_unit: 'kmpl',
    seats: 5,
    tags: ['mixed', 'family', 'clearance'],
    highlights: [
      'Balanced compact SUV proportions for both city traffic and weekend highways',
      'Conventional torque-converter automatic option alongside manual',
      'Practical 5-seat cabin with elevated driving visibility',
    ],
    safety_notes: 'No verified official NCAP score loaded in sample dataset; check Maruti Suzuki official specification sheet.',
    images: [
      commonsEntry('2022_Maruti_Suzuki_Brezza_ZXi+_(India)_front_view_03.png', 'front', '2022 Maruti Suzuki Brezza ZXi+ (India) front view', true),
      commonsEntry('Maruti_Vitara_Brezza.jpg', 'exterior', 'Maruti Suzuki Brezza exterior angle'),
      commonsEntry("Maruti_Suzuki's_Vitara_Brezza_ZDi_Plus_compact_SUV_(rear).jpg", 'rear', 'Maruti Suzuki Brezza rear exterior view'),
    ],
  },
  {
    slug: 'hyundai-creta',
    name: 'Hyundai Creta',
    manufacturer: 'Hyundai',
    model: 'Creta',
    generation: '2nd Gen Facelift (SU2i, India)',
    body_type: 'SUV',
    fuel_type: 'Petrol',
    transmission: 'Manual/CVT/DCT',
    price_lakh: 11,
    mileage_value: 17,
    mileage_unit: 'kmpl',
    seats: 5,
    tags: ['highway', 'family', 'tech', 'comfort'],
    highlights: [
      'Spacious 5-seater mid-size SUV tuned for ride comfort and highway stability',
      'Multiple transmission choices (Manual, IVT/CVT, DCT)',
      'Strong feature & cabin technology package',
    ],
    safety_notes: 'No verified official NCAP score loaded in sample dataset; verify current 6-airbag & ADAS variant specs with Hyundai India.',
    images: [
      commonsEntry('2024_Hyundai_Creta_1.5_MPi_SX(O)_(India)_front_view.png', 'front', '2024 Hyundai Creta SX(O) (India) front view', true),
      commonsEntry('2021_Hyundai_Creta_1.5_Style_(SU2id,_Indonesia)_rear_view_01.jpg', 'rear', 'Hyundai Creta (SU2) rear view'),
      commonsEntry('Hyundai_Creta_(Side),_Jakarta,_Indonesia.jpg', 'side', 'Hyundai Creta side profile'),
      commonsEntry('2022_Hyundai_Creta_(SU2)_1.5AT_grey_interior_view_in_Brunei.jpg', 'interior', 'Hyundai Creta (SU2) cabin interior'),
      commonsEntry('Hyundai_Creta_SU2_1.5_GLS_-_interior_view.jpg', 'dashboard', 'Hyundai Creta (SU2) dashboard view'),
    ],
  },
  {
    slug: 'kia-seltos',
    name: 'Kia Seltos',
    manufacturer: 'Kia',
    model: 'Seltos',
    generation: 'SP2i Facelift',
    body_type: 'SUV',
    fuel_type: 'Diesel',
    transmission: 'Manual/Automatic',
    price_lakh: 11,
    mileage_value: 18,
    mileage_unit: 'kmpl',
    seats: 5,
    tags: ['highway', 'family', 'tech', 'comfort'],
    highlights: [
      'Diesel efficiency suited to high-mileage highway commuters (~₹5.11/km est.)',
      'Connected tech cabin and composed highway dynamics',
      'Available in Manual and Automatic variants',
    ],
    safety_notes: 'No verified official NCAP score loaded in sample dataset; confirm variant-wise safety equipment with Kia India.',
    images: [
      commonsEntry('Kia_Seltos.png', 'front', 'Kia Seltos front exterior view', true),
      commonsEntry('Kia_Seltos_SP2_PE_Snow_White_Pearl_(9)_(cropped).jpg', 'exterior', 'Kia Seltos SP2 facelift exterior detail'),
      commonsEntry('2022_Kia_Seltos_EX_in_Snow_White_Pearl_(rear).jpg', 'rear', 'Kia Seltos rear exterior view'),
      commonsEntry('2021_Kia_Seltos_1.4_GT_Line_(SP2i,_Indonesia)_interior.jpg', 'interior', 'Kia Seltos cabin interior'),
      commonsEntry('2020_Kia_Seltos_SX_-_Interior_1.jpg', 'dashboard', 'Kia Seltos dashboard and infotainment layout'),
      commonsEntry('Kia_Seltos_Gravity_SP2_PE_Midnight_Green_(1).jpg', 'seating', 'Kia Seltos seating and trim interior'),
    ],
  },
  {
    slug: 'honda-city',
    name: 'Honda City',
    manufacturer: 'Honda',
    model: 'City',
    generation: '5th Gen (GN2)',
    body_type: 'Sedan',
    fuel_type: 'Petrol',
    transmission: 'Manual/CVT',
    price_lakh: 11.5,
    mileage_value: 18,
    mileage_unit: 'kmpl',
    seats: 5,
    tags: ['highway', 'comfort', 'reliability'],
    highlights: [
      'Refined i-VTEC petrol powertrain with smooth CVT option',
      'Generous rear legroom and composed highway ride quality',
      'Strong long-term mechanical reliability track record',
    ],
    safety_notes: 'No verified official NCAP score loaded in sample dataset; check Honda Sensing ADAS availability by trim.',
    images: [
      commonsEntry('Honda_City_1.5_i-VTEC_V_(VIII,_Facelift)_–_f_22032025.jpg', 'front', 'Honda City 1.5 i-VTEC front view', true),
      commonsEntry('2022_Honda_City_ZX_i-VTEC_(India)_rear_view.jpg', 'rear', '2022 Honda City ZX i-VTEC (India) rear view'),
      commonsEntry('Honda_City_GN2_FL2_1.5_RS_interior.jpg', 'interior', 'Honda City GN2 interior cabin view'),
      commonsEntry('2020_Honda_City_V_interior_(Malaysia)_02.png', 'dashboard', 'Honda City dashboard and steering cockpit'),
    ],
  },
  {
    slug: 'skoda-slavia',
    name: 'Skoda Slavia',
    manufacturer: 'Skoda',
    model: 'Slavia',
    generation: '1st Gen (MQB-A0-IN)',
    body_type: 'Sedan',
    fuel_type: 'Petrol',
    transmission: 'Manual/Automatic',
    price_lakh: 10.5,
    mileage_value: 18,
    mileage_unit: 'kmpl',
    seats: 5,
    tags: ['highway', 'performance', 'design'],
    highlights: [
      'Enthusiast-focused chassis stability and turbocharged performance options',
      'High sedan ground clearance tailored for Indian roads',
      'Clean European exterior styling',
    ],
    safety_notes: 'Sample dataset does not embed live NCAP certificates; verify official Global NCAP adult/child occupant rating with Skoda India.',
    images: [
      commonsEntry('2021_Škoda_Slavia_1.5_TSI_Style_(India)_front_view.png', 'front', 'Škoda Slavia 1.5 TSI Style (India) front view', true),
      commonsEntry('Skoda_Slavia_Side_view.jpg', 'side', 'Škoda Slavia side profile'),
    ],
  },
  {
    slug: 'maruti-ertiga',
    name: 'Maruti Ertiga',
    manufacturer: 'Maruti Suzuki',
    model: 'Ertiga',
    generation: '2nd Gen (2018–present)',
    body_type: 'MUV',
    fuel_type: 'CNG',
    transmission: 'Manual/Automatic',
    price_lakh: 9,
    mileage_value: 20,
    mileage_unit: 'kmpl-equiv',
    seats: 7,
    tags: ['family', 'mileage', 'maintenance'],
    highlights: [
      '7-seater family flexibility at ₹9 lakh sample price',
      'CNG option keeps estimated running cost near ₹3.08/km',
      'Low routine maintenance footprint across Maruti service network',
    ],
    safety_notes: 'No verified official NCAP score loaded in sample dataset; inspect current airbag/ESC fitment on CNG vs petrol trims.',
    images: [
      commonsEntry('2022_Maruti_Suzuki_Ertiga_LXi.jpg', 'front', '2022 Maruti Suzuki Ertiga front view', true),
      commonsEntry('2020_Suzuki_Ertiga_GX_(Rear).jpg', 'rear', 'Suzuki Ertiga rear exterior view'),
      commonsEntry('2019_Suzuki_Ertiga_Interior.jpg', 'interior', 'Suzuki Ertiga cabin & dashboard interior'),
    ],
  },
  {
    slug: 'toyota-innova-crysta',
    name: 'Toyota Innova Crysta',
    manufacturer: 'Toyota',
    model: 'Innova Crysta',
    generation: 'AN140 (2nd Gen)',
    body_type: 'MUV',
    fuel_type: 'Diesel',
    transmission: 'Manual/Automatic',
    price_lakh: 19,
    mileage_value: 15,
    mileage_unit: 'kmpl',
    seats: 7,
    tags: ['family', 'highway', 'reliability', 'resale', 'comfort'],
    highlights: [
      'Benchmark 7-seater highway tourer with strong resale value',
      'Durable diesel powertrain built for long-distance family travel',
      'Plush ride comfort with generous second- and third-row space',
    ],
    safety_notes: 'No verified official NCAP score loaded in sample dataset; verify airbag count and ESC specs for the selected trim.',
    images: [
      commonsEntry('Toyota_Innova_Crysta.jpg', 'front', 'Toyota Innova Crysta front exterior view', true),
      commonsEntry('Toyota_Innova_Crysta_2.4_Z_rear_left.jpg', 'rear', 'Toyota Innova Crysta 2.4 Z rear-quarter view'),
    ],
  },
  {
    slug: 'tata-nexon-ev',
    name: 'Tata Nexon EV',
    manufacturer: 'Tata Motors',
    model: 'Nexon EV',
    generation: '1st/Facelift Gen (India)',
    body_type: 'Compact SUV',
    fuel_type: 'Electric',
    transmission: 'Automatic',
    price_lakh: 12.5,
    mileage_value: 300,
    mileage_unit: 'km range (approx)',
    seats: 5,
    tags: ['city', 'tech', 'maintenance'],
    highlights: [
      'Very low estimated energy cost (~₹1.2/km with home charging)',
      'Zero tailpipe emissions and smooth single-speed automatic drive in traffic',
      'Connected EV telemetry and regenerative braking modes',
    ],
    safety_notes: 'No verified official NCAP score loaded in sample dataset; check latest Nexon.ev Bharat NCAP documentation.',
    images: [
      commonsEntry('2020_Tata_Nexon_EV_(India)_front_view.png', 'front', 'Tata Nexon EV (India) front view', true),
    ],
  },
  {
    slug: 'tata-punch-ev',
    name: 'Tata Punch EV',
    manufacturer: 'Tata Motors',
    model: 'Punch.ev',
    generation: 'Acti.ev (2024–present, India)',
    body_type: 'Compact SUV',
    fuel_type: 'Electric',
    transmission: 'Automatic',
    price_lakh: 10,
    mileage_value: 300,
    mileage_unit: 'km range (approx)',
    seats: 5,
    tags: ['city', 'maintenance', 'first'],
    highlights: [
      'Accessible entry electric SUV (₹10 lakh sample starting figure)',
      'Easy urban manoeuvrability with ~₹1.2/km estimated running cost',
      'Ideal for daily city commuters with home or office charging',
    ],
    safety_notes: 'No verified official NCAP score loaded in sample dataset; verify Punch.ev Bharat NCAP certificate with Tata Motors.',
    images: [
      commonsEntry('Tata_punch.ev.jpg', 'front', 'Tata Punch.ev front exterior view', true),
    ],
  },
];

export function seedDatabase(db) {
  const upsertVehicle = db.prepare(`
    INSERT INTO vehicles (
      slug, name, manufacturer, model, generation, body_type, fuel_type,
      transmission, price_lakh, mileage_value, mileage_unit, seats,
      tags_json, highlights_json, safety_notes, is_sample_data
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    ON CONFLICT(slug) DO UPDATE SET
      name = excluded.name,
      manufacturer = excluded.manufacturer,
      model = excluded.model,
      generation = excluded.generation,
      body_type = excluded.body_type,
      fuel_type = excluded.fuel_type,
      transmission = excluded.transmission,
      price_lakh = excluded.price_lakh,
      mileage_value = excluded.mileage_value,
      mileage_unit = excluded.mileage_unit,
      seats = excluded.seats,
      tags_json = excluded.tags_json,
      highlights_json = excluded.highlights_json,
      safety_notes = excluded.safety_notes
  `);

  const getVehicleId = db.prepare('SELECT id FROM vehicles WHERE slug = ?');
  const countImages = db.prepare('SELECT COUNT(*) AS cnt FROM vehicle_images WHERE vehicle_id = ?');
  const insertImage = db.prepare(`
    INSERT INTO vehicle_images (
      vehicle_id, image_url, image_type, source_name, source_url,
      license_information, is_primary, verification_status, caption
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  for (const v of SEED_VEHICLES) {
    upsertVehicle.run(
      v.slug,
      v.name,
      v.manufacturer,
      v.model,
      v.generation,
      v.body_type,
      v.fuel_type,
      v.transmission,
      v.price_lakh,
      v.mileage_value,
      v.mileage_unit,
      v.seats,
      JSON.stringify(v.tags),
      JSON.stringify(v.highlights),
      v.safety_notes
    );

    const row = getVehicleId.get(v.slug);
    const existing = countImages.get(row.id);
    if (existing.cnt > 0) continue;

    const providedByType = new Map(v.images.map((img) => [img.image_type, img]));
    for (const img of v.images) {
      insertImage.run(
        row.id,
        img.image_url,
        img.image_type,
        img.source_name,
        img.source_url,
        img.license_information,
        img.is_primary,
        img.verification_status,
        img.caption
      );
    }

    // Explicitly populate missing gallery angles as unavailable rather than showing wrong/repeated images
    for (const angle of ALL_IMAGE_TYPES) {
      if (!providedByType.has(angle)) {
        const missing = unavailableEntry(angle, v.name);
        insertImage.run(
          row.id,
          missing.image_url,
          missing.image_type,
          missing.source_name,
          missing.source_url,
          missing.license_information,
          missing.is_primary,
          missing.verification_status,
          missing.caption
        );
      }
    }
  }
}

if (process.argv[1] && process.argv[1].endsWith('seed.js')) {
  const db = getDatabase();
  seedDatabase(db);
  const count = db.prepare('SELECT COUNT(*) AS vehicles FROM vehicles').get();
  const imgCount = db.prepare("SELECT COUNT(*) AS verified FROM vehicle_images WHERE verification_status = 'verified'").get();
  console.log(`Seeded ${count.vehicles} vehicles with ${imgCount.verified} verified vehicle images.`);
}
