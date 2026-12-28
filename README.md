# Lake Urmia from Space: Water Area and Land Cover from Sentinel-2
 
This project uses Google Earth Engine (JavaScript) to measure how the water area of Lake Urmia changed from 2019 to 2026, and to map land cover around the lake in 2026 with a Random Forest classifier.
 
## Data
 
- Sentinel-2 surface reflectance (`COPERNICUS/S2_SR_HARMONIZED`)
- Cloud masking with Cloud Score+ (threshold 0.6)
- One median composite per year, from 15 August to 30 September
 
## 1. Water area, 2019–2026
 
Water was identified with the Normalized Difference Water Index, NDWI = (Green − NIR) / (Green + NIR), using NDWI > 0.
 
![Water area per year](images/water_area_chart.png)
 
### RGB composites
 
| 2019 | 2020 |
|---|---|
| ![2019](images/rgb_2019.png) | ![2020](images/rgb_2020.png) |
| **2021** | **2022** |
| ![2021](images/rgb_2021.png) | ![2022](images/rgb_2022.png) |
| **2023** | **2024** |
| ![2023](images/rgb_2023.png) | ![2024](images/rgb_2024.png) |
| **2025** | **2026** |
| ![2025](images/rgb_2025.png) | ![2026](images/rgb_2026.png) |
 
## 2. Land cover classification, 2026
 
### Training data
 
I drew training polygons in the Earth Engine Code Editor for four classes:
 
| Value | Class |
|---|---|
| 0 | Water |
| 1 | Salt |
| 2 | Vegetation |
| 3 | Bare land (including built-up areas) |
 
### Model
 
A Random Forest classifier with 100 trees, trained on up to 500 sampled pixels per class. Input features: Sentinel-2 bands B2, B3, B4, B8, B11 and B12, plus NDWI and NDVI.
 
### Accuracy
 
Check points were sampled from each predicted class, outside the training polygons. I labelled them by eye without seeing the model's prediction. Points marked as unsure were excluded.
 
 
### Classified map and confusion matrix
 
![Classified map](images/earth_engine_classification.png)
 
Blue: water. White: salt. Green: vegetation. Brown: bare land.
 
## How to run
 
1. Open `01_water_area.js` in the Earth Engine Code Editor and click Run.
2. In `02_classify.js`, draw four FeatureCollection imports (`water`, `salt`, `vegetation`, `bare`) with the property `class` set to 0–3, then click Run.
 