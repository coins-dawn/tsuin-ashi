# tsuin-ashi

静的サイトの試作です。

## 動かし方

```bash
cd web
python3 -m http.server 8000
# → http://localhost:8000/
```

## 作り

- `web/index.html` / `web/app.js` / `web/style.css`: 画面（MapLibre GL JS 4.7.1、地図は OpenFreeMap）
- `web/data/meshes.json` / `web/data/towns.json` / `web/data/bounds.geojson`: 集計済みのデータと町の境界
- `.github/workflows/pages.yml`: `main` への push で `web/` を GitHub Pages に出す

## データの出典とライセンス

いずれも加工して作成しています。

- 関越交通バス GTFS、上信観光バス GTFS（公共交通オープンデータセンター、CC BY 4.0）
- 昭和村 AIデマンドバス「ベジバス」、富岡市 デマンド型乗合タクシー「愛タク」の GTFS-Flex・需要情報（公共交通オープンデータセンター、CC BY 4.0）
- 国土数値情報（1kmメッシュ別将来推計人口、バス停留所、鉄道、行政区域）: 国土交通省
- 全国都市交通特性調査: 国土交通省
- 医療情報ネット: 厚生労働省
- 地図: OpenFreeMap、© OpenMapTiles、© OpenStreetMap contributors
