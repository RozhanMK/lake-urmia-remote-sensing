
/***************************************************************
 * PROJECT: Lake Urmia from Space
 * FILE: gee/01_sentinel2_acquisition.js
 *
 * PURPOSE:
 * Acquire annual Sentinel-2 Level-2A surface reflectance
 * composites for Lake Urmia, 2019–2026.
 *
 * SEASON:
 * August 15 – September 15 (inclusive)
 *
 * DATASET:
 * COPERNICUS/S2_SR_HARMONIZED
 *
 * EXPORTS:
 * 1. Four 10 m bands + valid observation count
 * 2. Two 20 m SWIR bands + valid observation count
 * 3. CSV acquisition metadata
 *
 * CRS: EPSG:32638 (UTM Zone 38N)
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
  endDay: 16, // Earth Engine filterDate end is exclusive.

  maxCloudPercentage: 80,

  collection: 'COPERNICUS/S2_SR_HARMONIZED',

  exportFolder: 'Lake_Urmia_Sentinel2',

  crs: 'EPSG:32638',

  scale10m: 10,
  scale20m: 20,

  noData: -9999,

  maxPixels: 1e13,

  previewYear: 2025
};


// =============================================================
// 2. STUDY AREA
// =============================================================

// Approximate study-area polygon around Lake Urmia.
// This is an analysis extent, NOT the lake's shoreline boundary.
//
// We will use a more precise lake/basin boundary for the
// subsequent water-area calculations.

var roi = ee.Geometry.Polygon([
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

Map.centerObject(roi, 8);

Map.addLayer(
  roi,
  {color: 'red'},
  'Study Area Boundary',
  true
);

print('Study area:', roi);
print('Configuration:', CONFIG);


// =============================================================
// 3. SENTINEL-2 BAND CONFIGURATION
// =============================================================

// Native 10 m bands.

var BANDS_10M = [
  'B2', // Blue
  'B3', // Green
  'B4', // Red
  'B8'  // Near Infrared
];

// Native 20 m bands.

var BANDS_20M = [
  'B11', // SWIR 1
  'B12'  // SWIR 2
];

var ALL_BANDS = BANDS_10M.concat(BANDS_20M);


// =============================================================
// 4. CLOUD AND SHADOW MASKING
// =============================================================

function maskAndScaleS2(image) {

  // Sentinel-2 Scene Classification Layer.
  var scl = image.select('SCL');

  // Exclude:
  // 0 = No data
  // 1 = Saturated or defective pixels
  // 3 = Cloud shadows
  // 8 = Medium probability clouds
  // 9 = High probability clouds
  // 10 = Thin cirrus
  // 11 = Snow or ice

  var cloudMask = scl.neq(0)
    .and(scl.neq(1))
    .and(scl.neq(3))
    .and(scl.neq(8))
    .and(scl.neq(9))
    .and(scl.neq(10))
    .and(scl.neq(11));

  // Select spectral bands and convert integer DN values
  // into surface reflectance (0–1 approximately).

  var spectralBands = image
    .select(ALL_BANDS)
    .multiply(0.0001);

  // Apply the SCL mask.
  var maskedImage = spectralBands.updateMask(cloudMask);

  // Preserve acquisition metadata.
  return maskedImage.copyProperties(
    image,
    [
      'system:time_start',
      'CLOUDY_PIXEL_PERCENTAGE',
      'MGRS_TILE'
    ]
  );
}


// =============================================================
// 5. BUILD AN ANNUAL IMAGE COLLECTION
// =============================================================

function getAnnualCollection(year) {

  var startDate = ee.Date.fromYMD(
    year,
    CONFIG.startMonth,
    CONFIG.startDay
  );

  var endDate = ee.Date.fromYMD(
    year,
    CONFIG.endMonth,
    CONFIG.endDay
  );

  var collection = ee.ImageCollection(CONFIG.collection)
    .filterBounds(roi)
    .filterDate(startDate, endDate)
    .filter(
      ee.Filter.lte(
        'CLOUDY_PIXEL_PERCENTAGE',
        CONFIG.maxCloudPercentage
      )
    )
    .map(maskAndScaleS2);

  return collection;
}


// =============================================================
// 6. CREATE ANNUAL COMPOSITES
// =============================================================

function createAnnualExports(year) {

  print('======================================');
  print('Processing year:', year);

  var collection = getAnnualCollection(year);

  var sceneCount = collection.size();

  // Print the number of available Sentinel-2 granules.
  print('Available granules for ' + year + ':', sceneCount);

  // Record acquisition dates.
  var acquisitionDates = ee.List(
    collection.aggregate_array('system:time_start')
  ).map(function(timestamp) {

    return ee.Date(timestamp).format('YYYY-MM-dd');

  });

  print(
    'Acquisition dates for ' + year + ':',
    acquisitionDates
  );

  // Build metadata for the final CSV.
  var metadata = ee.Feature(null, {

    year: year,

    start_date: ee.Date.fromYMD(
      year,
      CONFIG.startMonth,
      CONFIG.startDay
    ).format('YYYY-MM-dd'),

    end_date_exclusive: ee.Date.fromYMD(
      year,
      CONFIG.endMonth,
      CONFIG.endDay
    ).format('YYYY-MM-dd'),

    scene_count: sceneCount,

    first_acquisition: ee.Algorithms.If(
      sceneCount.gt(0),
      ee.Date(
        collection.aggregate_min('system:time_start')
      ).format('YYYY-MM-dd'),
      'NONE'
    ),

    last_acquisition: ee.Algorithms.If(
      sceneCount.gt(0),
      ee.Date(
        collection.aggregate_max('system:time_start')
      ).format('YYYY-MM-dd'),
      'NONE'
    ),

    acquisition_dates: acquisitionDates.join(';'),

    max_scene_cloud_percentage:
      CONFIG.maxCloudPercentage,

    dataset: CONFIG.collection,

    study_year: year

  });

  metadataFeatures.push(metadata);


  // -----------------------------------------------------------
  // Check that imagery exists before creating export tasks.
  // -----------------------------------------------------------

  sceneCount.evaluate(function(count) {

    if (count === 0) {

      print(
        'WARNING: No images found for ' + year +
        '. No export tasks created.'
      );

      return;
    }

    print(
      'Creating exports for ' + year +
      ' using ' + count + ' granules.'
    );


    // ---------------------------------------------------------
    // 6A. MEDIAN COMPOSITE
    // ---------------------------------------------------------

    var medianComposite = collection
      .median()
      .clip(roi);


    // ---------------------------------------------------------
    // 6B. 10 METER COMPOSITE
    // ---------------------------------------------------------

    // Median reflectance for 10 m spectral bands.

    var reflectance10m = medianComposite
      .select(BANDS_10M);

    // Number of valid observations per pixel.
    // Useful for evaluating temporal data coverage.

    var observationCount10m = collection
      .select('B8')
      .count()
      .rename('n_obs');

    var composite10m = reflectance10m
      .addBands(observationCount10m)
      .toFloat()
      .clip(roi);

    print(
      '10 m composite for ' + year + ':',
      composite10m
    );


    // ---------------------------------------------------------
    // 6C. 20 METER COMPOSITE
    // ---------------------------------------------------------

    var reflectance20m = medianComposite
      .select(BANDS_20M);

    var observationCount20m = collection
      .select('B11')
      .count()
      .rename('n_obs');

    var composite20m = reflectance20m
      .addBands(observationCount20m)
      .toFloat()
      .clip(roi);

    print(
      '20 m composite for ' + year + ':',
      composite20m
    );


    // ---------------------------------------------------------
    // 6D. EXPORT 10 METER GEOTIFF
    // ---------------------------------------------------------

    var export10m = composite10m.unmask(
      CONFIG.noData,
      false
    );

    Export.image.toDrive({

      image: export10m,

      description:
        'LakeUrmia_S2_' + year + '_10m',

      folder: CONFIG.exportFolder,

      fileNamePrefix:
        'LakeUrmia_S2_' + year + '_10m',

      region: roi,

      scale: CONFIG.scale10m,

      crs: CONFIG.crs,

      maxPixels: CONFIG.maxPixels,

      fileFormat: 'GeoTIFF',

      formatOptions: {
        cloudOptimized: true,
        noData: CONFIG.noData
      }

    });


    // ---------------------------------------------------------
    // 6E. EXPORT 20 METER GEOTIFF
    // ---------------------------------------------------------

    var export20m = composite20m.unmask(
      CONFIG.noData,
      false
    );

    Export.image.toDrive({

      image: export20m,

      description:
        'LakeUrmia_S2_' + year + '_20m',

      folder: CONFIG.exportFolder,

      fileNamePrefix:
        'LakeUrmia_S2_' + year + '_20m',

      region: roi,

      scale: CONFIG.scale20m,

      crs: CONFIG.crs,

      maxPixels: CONFIG.maxPixels,

      fileFormat: 'GeoTIFF',

      formatOptions: {
        cloudOptimized: true,
        noData: CONFIG.noData
      }

    });


    print(
      'Export tasks created for year ' + year
    );

  });

}


// =============================================================
// 7. PREVIEW A SAMPLE YEAR
// =============================================================

var previewCollection = getAnnualCollection(
  CONFIG.previewYear
);

print(
  'Preview year image count:',
  previewCollection.size()
);

previewCollection.size().evaluate(function(count) {

  if (count === 0) {

    print(
      'No preview images available for ' +
      CONFIG.previewYear
    );

    return;
  }

  var preview = previewCollection
    .median()
    .clip(roi);

  // True-color composite.
  Map.addLayer(
    preview,
    {
      bands: ['B4', 'B3', 'B2'],
      min: 0.02,
      max: 0.30,
      gamma: 1.2
    },
    'True Color ' + CONFIG.previewYear,
    true
  );

  // False-color composite.
  // Vegetation generally appears red.

  Map.addLayer(
    preview,
    {
      bands: ['B8', 'B4', 'B3'],
      min: 0.02,
      max: 0.40,
      gamma: 1.2
    },
    'False Color ' + CONFIG.previewYear,
    false
  );

  // MNDWI preview.
  // This is a preliminary index visualization.

  var mndwi = preview.normalizedDifference(
    ['B3', 'B11']
  ).rename('MNDWI');

  Map.addLayer(
    mndwi,
    {
      min: -0.5,
      max: 0.8,
      palette: [
        '8c510a',
        'd8b365',
        'f6e8c3',
        'c7eae5',
        '01665e',
        '003c30'
      ]
    },
    'MNDWI ' + CONFIG.previewYear,
    false
  );

});


// =============================================================
// 8. CREATE EXPORT TASKS FOR ALL YEARS
// =============================================================

var metadataFeatures = [];

for (
  var year = CONFIG.startYear;
  year <= CONFIG.endYear;
  year++
) {

  createAnnualExports(year);

}


// =============================================================
// 9. EXPORT ACQUISITION METADATA
// =============================================================

var metadataCollection = ee.FeatureCollection(
  metadataFeatures
);

Export.table.toDrive({

  collection: metadataCollection,

  description: 'LakeUrmia_Sentinel2_Metadata',

  folder: CONFIG.exportFolder,

  fileNamePrefix: 'LakeUrmia_Sentinel2_Metadata',

  fileFormat: 'CSV'

});


// =============================================================
// 10. FINISH
// =============================================================

print('======================================');

print('Lake Urmia acquisition script loaded.');

print(
  'Expected annual composites:',
  CONFIG.endYear - CONFIG.startYear + 1
);

print('Expected image exports: 16');

print('Expected metadata exports: 1');

print(
  'Open the Tasks tab to start the exports.'
);

print('======================================');
