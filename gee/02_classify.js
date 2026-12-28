// Lake Urmia 2026: Random Forest land cover + blind accuracy check
//   water (class = 0), salt (class = 1), vegetation (class = 2), bare (class = 3)
var SAVED = [];   // paste your saved labels here to resume, e.g. [0,1,1,3]
var roi = (typeof lake !== 'undefined') ? lake : ee.Geometry.Rectangle([44.9, 36.95, 46.05, 38.35]);

var img = ee.ImageCollection('COPERNICUS/S2_SR_HARMONIZED')
  .filterBounds(roi).filterDate('2026-08-15', '2026-10-01')
  .linkCollection(ee.ImageCollection('GOOGLE/CLOUD_SCORE_PLUS/V1/S2_HARMONIZED'), ['cs_cdf'])
  .map(function (i) { return i.updateMask(i.select('cs_cdf').gte(0.6)).divide(10000); })
  .median().select(['B2', 'B3', 'B4', 'B8', 'B11', 'B12']).clip(roi);
img = img
  .addBands(img.normalizedDifference(['B3', 'B8']).rename('NDWI'))
  .addBands(img.normalizedDifference(['B8', 'B4']).rename('NDVI'));
var bands = img.bandNames();

var polys = water.merge(salt).merge(vegetation).merge(bare);
var train = img.addBands(ee.Image().paint(polys, 'class').rename('class'))
  .stratifiedSample({numPoints: 500, classBand: 'class', region: polys.geometry(),
                     scale: 20, seed: 1, tileScale: 8});
var rf = ee.Classifier.smileRandomForest(100).train(train, 'class', bands);
var classified = img.classify(rf);

// Check points: 55 per predicted class, outside the training polygons, shuffled
var outside = ee.Image().paint(polys, 1).mask().not();
var points = classified.updateMask(outside)
  .stratifiedSample({numPoints: 55, classBand: 'classification', region: roi,
                     scale: 20, seed: 42, geometries: true, tileScale: 8})
  .randomColumn('r', 7).sort('r');

var rgb = {bands: ['B4', 'B3', 'B2'], min: 0, max: 0.35};
var map = ui.Map();
map.setOptions('SATELLITE');
map.addLayer(img, rgb, 'RGB 2026');
map.addLayer(img, {bands: ['B8', 'B4', 'B3'], min: 0, max: 0.5}, 'False colour', false);
var info = ui.Label('Loading points...');
var saved = ui.Textbox({value: JSON.stringify(SAVED), style: {stretch: 'horizontal'}});
var panel = ui.Panel({style: {width: '300px'}});
ui.root.widgets().reset([ui.SplitPanel(panel, map)]);

points.evaluate(function (fc, error) {
  if (error) { info.setValue('Error: ' + error); return; }
  var list = fc.features, labels = SAVED.slice();

  function show() {
    saved.setValue(JSON.stringify(labels));
    if (labels.length >= list.length) { finish(); return; }
    var c = list[labels.length].geometry.coordinates;
    info.setValue('Point ' + (labels.length + 1) + ' of ' + list.length + ': what is inside the circle?');
    map.layers().set(2, ui.Map.Layer(ee.FeatureCollection([ee.Feature(ee.Geometry.Point(c).buffer(40))]).style({color: 'ff00ff', fillColor: '00000000', width: 3}), {}, 'point'));
    map.setCenter(c[0], c[1], 16);
  }

  function finish() {
    info.setValue('Done. Results are below.');
    var checked = list.map(function (f, i) {
      return ee.Feature(null, {label: labels[i], classification: f.properties.classification});
    });
    var m = ee.FeatureCollection(checked).filter(ee.Filter.gte('label', 0))
      .errorMatrix('label', 'classification', [0, 1, 2, 3]);
    function add(title, value) {
      var out = ui.Label(title + ': ...');
      panel.add(out);
      value.evaluate(function (v) { out.setValue(title + ': ' + JSON.stringify(v)); });
    }
    add('Confusion matrix (rows = your labels)', m);
    add('Overall accuracy', m.accuracy());
    add('Kappa', m.kappa());
    add('Producer accuracy', m.producersAccuracy());
    add('User accuracy', m.consumersAccuracy());
    map.layers().set(2, ui.Map.Layer(classified, {min: 0, max: 3,
      palette: ['1f5fd0', 'ffffff', '2e9e3f', 'b08a5a']}, 'Classification'));
    map.centerObject(roi, 9);
  }

  panel.add(info);
  ['Water', 'Salt', 'Vegetation', 'Bare / built-up', 'Unsure'].forEach(function (name, k) {
    panel.add(ui.Button(name, function () {
      if (labels.length < list.length) { labels.push(k === 4 ? -1 : k); show(); }
    }, false, {stretch: 'horizontal'}));
  });
  panel.add(ui.Button('Undo', function () { labels.pop(); show(); }));
  panel.add(ui.Label('Copy this text often; it is your saved progress:'));
  panel.add(saved);
  show();
});
