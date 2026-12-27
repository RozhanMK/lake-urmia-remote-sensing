
/***************************************************************
 * PROJECT: Lake Urmia from Space
 * FILE: gee/02_spectral_indices.js
 *
 * PURPOSE:
 * Calculate annual NDWI, NDVI and MNDWI composites and estimate
 * Lake Urmia's water surface area for 2019–2026.
 *
 * DATASET:
 * COPERNICUS/S2_SR_HARMONIZED
 *
 * SEASON:
 * August 15 – September 15
 *
 * OUTPUT:
 * LakeUrmia_Annual_Water_Statistics.csv
 *
 * IMPORTANT:
 * The basin boundary below is provisional and must be refined
 * against an authoritative historical lake/basin boundary.
 ***************************************************************/


// =============================================================
// 1. CONFIGURATION
// =============================================================

var CONFIG = {

  startYear: 2019,
  endYear: 2026,

  startMonth: 8,
  startDay: 15,

  endMonth: 9,
  endDay: 16,

  maxCloudPercentage: 80,

  collection: 'COPERNICUS/S2_SR_HARMONIZED',

  exportFolder: 'Lake_Urmia_Analysis',

  crs: 'EPSG:32638',

  scale: 20,

  // Initial MNDWI water threshold.
  // This is a starting hypothesis, NOT a validated threshold.
  mndwiThreshold: 0.0,

  previewYear: 2025,

  maxPixels: 1e13

};


// =============================================================
// 2. GEOGRAPHIC BOUNDARIES
// =============================================================

// Broader study area.
// Includes the lake and surrounding land.

var studyArea = ee.Geometry.Polygon([
  [
    [44.55, 36.95],
    [44.75, 36.75],
    [46.65, 36.85],
    [46.95, 37.35],
    [46.80, 38.25],
    [46.25, 38.55],
    [45.15, 38.45],
    [44.55, 37.95],
    [44.55, 36.95]
  ]
]);


// Provisional Lake Urmia basin measurement area.
//
// This deliberately includes exposed lakebed so that we can
// measure the changing water extent within a consistent region.
//
// Replace this with a validated historical lake/basin polygon
// before reporting final scientific measurements.

var lakeBasin = ee.Geometry.Polygon([
  [
    [44.95, 37.35],
    [45.10, 37.15],
    [45.65, 37.20],
    [46.15, 37.45],
    [46.35, 37.85],
    [46.25, 38.25],
    [45.85, 38.40],
    [45.35, 38.35],
    [45.00, 38.05],
    [44.95, 37.35]
  ]
]);


// =============================================================
// 3. MAP CONFIGURATION
// =============================================================

Map.centerObject(studyArea, 8);

Map.addLayer(
  studyArea,
  {color: 'red'},
  'Broader Study Area',
  false
);

Map.addLayer(
  lakeBasin,
  {color: 'yellow'},
  'Provisional Lake Basin',
  true
);

print('Study area:', studyArea);
print('Lake basin:', lakeBasin);


// =============================================================
// 4. CLOUD MASKING AND REFLECTANCE SCALING
// =============================================================

function maskClouds(image) {

  var scl = image.select('SCL');

  // Exclude clouds, shadows, snow, and defective pixels.

  var mask = scl.neq(0)
    .and(scl.neq(1))
    .and(scl.neq(3))
    .and(scl.neq(8))
    .and(scl.neq(9))
    .and(scl.neq(10))
    .and(scl.neq(11));

  return image
    .select([
      'B2',
      'B3',
      'B4',
      'B8',
      'B11',
      'B12'
    ])
    .multiply(0.0001)
    .updateMask(mask)
    .copyProperties(image, [
      'system:time_start',
      'CLOUDY_PIXEL_PERCENTAGE'
    ]);

}


// =============================================================
// 5. GET ANNUAL SENTINEL-2 COLLECTION
// =============================================================

function getCollection(year) {

  var start = ee.Date.fromYMD(
    year,
    CONFIG.startMonth,
    CONFIG.startDay
  );

  var end = ee.Date.fromYMD(
    year,
    CONFIG.endMonth,
    CONFIG.endDay
  );

  return ee.ImageCollection(CONFIG.collection)
    .filterBounds(studyArea)
    .filterDate(start, end)
    .filter(
      ee.Filter.lte(
        'CLOUDY_PIXEL_PERCENTAGE',
        CONFIG.maxCloudPercentage
      )
    )
    .map(maskClouds);

}


// =============================================================
// 6. CALCULATE SPECTRAL INDICES
// =============================================================

function calculateIndices(composite) {

  // NDWI = (Green - NIR) / (Green + NIR)

  var ndwi = composite
    .normalizedDifference(['B3', 'B8'])
    .rename('NDWI');

  // NDVI = (NIR - Red) / (NIR + Red)

  var ndvi = composite
    .normalizedDifference(['B8', 'B4'])
    .rename('NDVI');

  // MNDWI = (Green - SWIR1) / (Green + SWIR1)

  var mndwi = composite
    .normalizedDifference(['B3', 'B11'])
    .rename('MNDWI');

  return composite
    .addBands(ndwi)
    .addBands(ndvi)
    .addBands(mndwi);

}


// =============================================================
// 7. CREATE VISUALIZATION PARAMETERS
// =============================================================

var NDWI_VIS = {

  min: -0.5,
  max: 0.8,

  palette: [
    '8c510a',
    'd8b365',
    'f6e8c3',
    'c7eae5',
    '5ab4ac',
    '01665e',
    '003c30'
  ]

};


var NDVI_VIS = {

  min: -0.5,
  max: 0.9,

  palette: [
    '8c510a',
    'd8b365',
    'f6e8c3',
    'a6d96a',
    '1a9850',
    '006837'
  ]

};


var MNDWI_VIS = {

  min: -0.5,
  max: 0.8,

  palette: [
    'a6611a',
    'dfc27d',
    'f5f5f5',
    '80cdc1',
    '018571'
  ]

};


// =============================================================
// 8. CALCULATE ANNUAL WATER AREA
// =============================================================

function calculateWaterArea(indices, observationCount) {

  var mndwi = indices.select('MNDWI');

  // Initial water classification.
  // Threshold will later be calibrated using reference samples.

  var waterMask = mndwi.gt(CONFIG.mndwiThreshold)
    .rename('water');

  // Pixel area in square metres.

  var pixelArea = ee.Image.pixelArea();

  // Calculate water area.

  var waterAreaDictionary = pixelArea
    .updateMask(waterMask)
    .reduceRegion({

      reducer: ee.Reducer.sum(),

      geometry: lakeBasin,

      scale: CONFIG.scale,

      crs: CONFIG.crs,

      maxPixels: CONFIG.maxPixels,

      tileScale: 4

    });

  var waterAreaM2 = ee.Number(
    waterAreaDictionary.get('area', 0)
  );

  var waterAreaKm2 = waterAreaM2.divide(1e6);


  // Calculate valid observation coverage.
  // A pixel is valid if at least one usable observation exists.

  var validMask = observationCount.gt(0);

  var validAreaDictionary = pixelArea
    .updateMask(validMask)
    .reduceRegion({

      reducer: ee.Reducer.sum(),

      geometry: lakeBasin,

      scale: CONFIG.scale,

      crs: CONFIG.crs,

      maxPixels: CONFIG.maxPixels,

      tileScale: 4

    });

  var validAreaM2 = ee.Number(
    validAreaDictionary.get('area', 0)
  );

  var totalBasinAreaM2 = lakeBasin.area(1);

  var coveragePercentage = validAreaM2
    .divide(totalBasinAreaM2)
    .multiply(100);


  // Mean number of valid observations per pixel.

  var observationDictionary = observationCount
    .reduceRegion({

      reducer: ee.Reducer.mean(),

      geometry: lakeBasin,

      scale: CONFIG.scale,

      crs: CONFIG.crs,

      maxPixels: CONFIG.maxPixels,

      tileScale: 4

    });

  var meanObservations = observationDictionary.get('n_obs');


  return ee.Dictionary({

    water_area_km2: waterAreaKm2,

    valid_coverage_percent: coveragePercentage,

    valid_area_km2: validAreaM2.divide(1e6),

    basin_area_km2: totalBasinAreaM2.divide(1e6),

    mean_observations_per_pixel: meanObservations

  });

}


// =============================================================
// 9. PROCESS ONE YEAR
// =============================================================

function processYear(year) {

  print('====================================');
  print('Processing year:', year);

  var collection = getCollection(year);

  var sceneCount = collection.size();

  print(
    'Available image granules:',
    sceneCount
  );


  // Median annual seasonal composite.

  var composite = collection
    .median()
    .clip(studyArea);


  // Count valid observations per pixel.

  var observationCount = collection
    .select('B11')
    .count()
    .rename('n_obs')
    .clip(studyArea);


  // Calculate indices.

  var indices = calculateIndices(composite);


  // Calculate annual water statistics.

  var statistics = calculateWaterArea(
    indices,
    observationCount
  );


  // Construct output feature.

  var feature = ee.Feature(null, {

    year: year,

    scene_count: sceneCount,

    water_area_km2:
      statistics.get('water_area_km2'),

    valid_coverage_percent:
      statistics.get('valid_coverage_percent'),

    valid_area_km2:
      statistics.get('valid_area_km2'),

    basin_area_km2:
      statistics.get('basin_area_km2'),

    mean_observations_per_pixel:
      statistics.get('mean_observations_per_pixel'),

    mndwi_threshold:
      CONFIG.mndwiThreshold,

    start_date:
      year + '-08-15',

    end_date:
      year + '-09-15'

  });


  return {

    feature: feature,

    indices: indices,

    observationCount: observationCount,

    collection: collection

  };

}


// =============================================================
// 10. PROCESS ALL EIGHT YEARS
// =============================================================

var annualFeatures = [];

var previewResults = null;

for (
  var year = CONFIG.startYear;
  year <= CONFIG.endYear;
  year++
) {

  var result = processYear(year);

  annualFeatures.push(result.feature);

  if (year === CONFIG.previewYear) {

    previewResults = result;

  }

}


// =============================================================
// 11. EXPORT ANNUAL STATISTICS
// =============================================================

var annualStatistics = ee.FeatureCollection(
  annualFeatures
);

print(
  'Annual water statistics:',
  annualStatistics
);

Export.table.toDrive({

  collection: annualStatistics,

  description: 'LakeUrmia_Annual_Water_Statistics',

  folder: CONFIG.exportFolder,

  fileNamePrefix: 'LakeUrmia_Annual_Water_Statistics',

  fileFormat: 'CSV'

});


// =============================================================
// 12. PREVIEW 2025 SPECTRAL INDICES
// =============================================================

var previewIndices = previewResults.indices;

var previewObservations =
  previewResults.observationCount;


// True color.

Map.addLayer(

  previewResults.collection.median().clip(studyArea),

  {

    bands: ['B4', 'B3', 'B2'],

    min: 0.02,

    max: 0.30,

    gamma: 1.2

  },

  'True Color ' + CONFIG.previewYear,

  false

);


// NDWI.

Map.addLayer(

  previewIndices.select('NDWI'),

  NDWI_VIS,

  'NDWI ' + CONFIG.previewYear,

  false

);


// NDVI.

Map.addLayer(

  previewIndices.select('NDVI'),

  NDVI_VIS,

  'NDVI ' + CONFIG.previewYear,

  false

);


// MNDWI.

Map.addLayer(

  previewIndices.select('MNDWI'),

  MNDWI_VIS,

  'MNDWI ' + CONFIG.previewYear,

  true

);


// Initial water mask.

var previewWaterMask = previewIndices
  .select('MNDWI')
  .gt(CONFIG.mndwiThreshold);

Map.addLayer(

  previewWaterMask.selfMask(),

  {palette: ['0066ff']},

  'Initial Water Mask ' + CONFIG.previewYear,

  false

);


// Observation count.

Map.addLayer(

  previewObservations,

  {

    min: 0,

    max: 10,

    palette: [
      '8c2d04',
      'ec7014',
      'fec44f',
      'a1d99b',
      '238443'
    ]

  },

  'Valid Observation Count ' + CONFIG.previewYear,

  false

);


// =============================================================
// 13. DISPLAY SUMMARY
// =============================================================

print('====================================');

print('Lake Urmia spectral analysis loaded.');

print('Years:', CONFIG.startYear, '-', CONFIG.endYear);

print('Indices: NDWI, NDVI, MNDWI');

print('Initial MNDWI threshold:', CONFIG.mndwiThreshold);

print('Water statistics CSV export created.');

print('Open Tasks to run the CSV export.');

print('====================================');
