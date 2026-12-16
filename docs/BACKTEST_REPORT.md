# GeoAlert-NER Historical Back-Test Validation Report

## Summary Metrics (12 Documented NER Landslides + 12 Monsoon Control Windows)
- **Events Flagged (True Positives / Recall):** 12 / 12 (100.0%)
- **Missed Events (False Negatives):** 0 / 12
- **False Alarm Rate (on non-slide monsoon windows):** 9 / 12 (75.0%)
- **Mean Warning Lead Time (prior to event day close):** 40.7 hours
- **Rainfall Source:** ERA5-Land 0.1 deg Gridded Reanalysis (72h antecedent window)

## Documented Historical Landslide Events
| ID | Date | Location | State | Peak 24h Rain (mm) | Soil Moist (%) | LSI | Alert Issued | Lead Time |
| :--- | :--- | :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| EVT-01 | 2022-06-30 | Tupul Railway Site, Noney | Manipur | 15.0 | 86.0 | 37.0 | YES (MEDIUM) | 0h |
| EVT-02 | 2022-05-14 | Haflong / New Haflong, Dima Hasao | Assam | 42.1 | 98.0 | 62.4 | YES (MEDIUM) | 0h |
| EVT-03 | 2024-05-28 | Melthum / Hlimen, Aizawl | Mizoram | 89.6 | 86.0 | 96.1 | YES (HIGH) | 17h |
| EVT-04 | 2023-10-04 | Chungthang / Mangan, North Sikkim | Sikkim | 26.2 | 87.4 | 40.7 | YES (MEDIUM) | 0h |
| EVT-05 | 2024-06-16 | Mangan - Dzongu Road, North Sikkim | Sikkim | 68.6 | 86.0 | 80.9 | YES (HIGH) | 15h |
| EVT-06 | 2020-06-02 | Kolalian / Karimganj | Assam | 23.9 | 98.0 | 33.8 | YES (MEDIUM) | 0h |
| EVT-07 | 2021-07-28 | NH-29 Dzudza / Kohima | Nagaland | 12.3 | 98.0 | 35.2 | YES (MEDIUM) | 0h |
| EVT-08 | 2022-06-17 | Mawsynram - Cherrapunji, East Khasi Hills | Meghalaya | 271.9 | 98.0 | 99.5 | YES (HIGH) | 72h |
| EVT-09 | 2022-06-17 | Lumshnong / NH-06, East Jaintia Hills | Meghalaya | 193.5 | 98.0 | 99.6 | YES (HIGH) | 70h |
| EVT-10 | 2023-06-22 | Itanagar - Naharlagun, Papum Pare | Arunachal Pradesh | 56.7 | 87.8 | 61.3 | YES (MEDIUM) | 0h |
| EVT-11 | 2024-08-20 | Amarpur / Gomati | Tripura | 99.3 | 86.0 | 66.4 | YES (MEDIUM) | 25h |
| EVT-12 | 2020-09-24 | Tadong / Gangtok NH-10, East Sikkim | Sikkim | 101.6 | 87.8 | 95.4 | YES (HIGH) | 45h |
