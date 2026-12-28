// Lake Urmia: yearly late-summer water area, 2019-2026
var roi = (typeof lake !== 'undefined') ? lake : ee.Geometry.Rectangle([44.9, 36.95, 46.05, 38.35]);
var years = [2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026];
var csPlus = ee.ImageCollection('GOOGLE/CLOUD_SCORE_PLUS/V1/S2_HARMONIZED');

function composite(year) {
  return ee.ImageCollection('COPERNICUS/S2_SR_HARMONIZED')
    .filterBounds(roi)
    .filterDate(year + '-08-15', year + '-10-01')
    .linkCollection(csPlus, ['cs_cdf'])
    .map(function (img) {
      return img.updateMask(img.select('cs_cdf').gte(0.6)).divide(10000);
    })
    .median()
    .select(['B2', 'B3', 'B4', 'B8', 'B11', 'B12'])
    .clip(roi);
}

Map.centerObject(roi, 9);
var rows = years.map(function (year) {
  var img = composite(year);
  var water = img.normalizedDifference(['B3', 'B8']).gt(0);   // NDWI > 0
  Map.addLayer(img, {bands: ['B4', 'B3', 'B2'], min: 0, max: 0.35}, 'RGB ' + year, year === 2026);
  Map.addLayer(water.selfMask(), {palette: ['0057ff']}, 'Water ' + year, false);
  var area = water.multiply(ee.Image.pixelArea()).divide(1e6).rename('km2')
    .reduceRegion({reducer: ee.Reducer.sum(), geometry: roi, scale: 30,
                   maxPixels: 1e10, tileScale: 8});
  return ee.Feature(null, {year: String(year), water_km2: area.get('km2')});
});
var table = ee.FeatureCollection(rows);

print(ui.Chart.feature.byFeature(table, 'year', 'water_km2')
  .setChartType('ColumnChart')
  .setOptions({title: 'Lake Urmia water area (km2), 15 Aug - 30 Sep'}));

Export.table.toDrive({collection: table, description: 'urmia_water_area', fileFormat: 'CSV'});