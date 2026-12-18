import assert from 'node:assert/strict';
import test from 'node:test';
import { createDatabase } from '../server/db/database.js';
import { seedDatabase } from '../server/db/seed.js';
import { getVehicleByIdentifier, listVehicles, markImageStatus } from '../server/services/vehicleService.js';

test('vehicle_images schema contains required columns and authentic per-vehicle URLs', () => {
  const db = createDatabase(':memory:');
  seedDatabase(db);

  const cols = db.prepare("PRAGMA table_info('vehicle_images')").all().map((c) => c.name);
  for (const required of [
    'vehicle_id',
    'image_url',
    'image_type',
    'source_name',
    'source_url',
    'license_information',
    'is_primary',
    'verification_status',
  ]) {
    assert.ok(cols.includes(required), `Missing required column: ${required}`);
  }

  const vehicles = listVehicles(db);
  assert.equal(vehicles.length, 11);

  // Every vehicle must have a unique primary image URL (no shared/repeated image across cars)
  const seenPrimaryUrls = new Set();
  for (const v of vehicles) {
    assert.ok(v.primary_image, `${v.name} should have a primary verified image`);
    assert.equal(v.primary_image.verification_status, 'verified');
    assert.ok(v.primary_image.source_url.startsWith('https://commons.wikimedia.org/wiki/File:'));
    assert.ok(
      !seenPrimaryUrls.has(v.primary_image.image_url),
      `Duplicate primary image URL detected for ${v.name}`
    );
    seenPrimaryUrls.add(v.primary_image.image_url);
  }
});

test('missing angles are explicitly marked unavailable rather than substituting wrong vehicle images', () => {
  const db = createDatabase(':memory:');
  seedDatabase(db);

  const creta = getVehicleByIdentifier(db, 'hyundai-creta');
  assert.ok(creta);
  const bootImg = creta.images.find((i) => i.image_type === 'boot');
  assert.ok(bootImg);
  assert.equal(bootImg.verification_status, 'unavailable');
  assert.equal(bootImg.image_url, null);

  // Broken image reporting updates status safely
  const frontImg = creta.images.find((i) => i.image_type === 'front');
  assert.equal(frontImg.verification_status, 'verified');
  const changed = markImageStatus(db, frontImg.id, 'broken');
  assert.equal(changed, true);

  const updated = getVehicleByIdentifier(db, 'hyundai-creta');
  const reloadedFront = updated.images.find((i) => i.id === frontImg.id);
  assert.equal(reloadedFront.verification_status, 'broken');
});
