# VeriDoktoru — Tarayıcı İçi CSV Röntgeni, Veri Temizleme & Auto Scikit-learn

VeriDoktoru, herhangi bir CSV/TSV veri kümesini tarayıcıda analiz eden, eksik/aykırı/kopya verileri tek tıkla temizleyen, etkileşimli Histogram/Korelasyon ısı haritası çizen ve o veri setine özel sızıntısız **Scikit-learn `ColumnTransformer + Pipeline`** Python kodu üreten web uygulamasıdır.

## Özellikler
- **RFC-4180 CSV & Dosya Yükleme**: Sürükle-bırak `.csv`/`.tsv` desteği ve hazır E-Ticaret, Öğrenci, Diyabet Klinik veri kümeleri.
- **Tek Tıkla Veri Cerrahisi + Geri Al**: Sayısal eksikleri medyanla doldurma, kategorik eksikleri modla doldurma, kopya satır silme, IQR winsorization ve temiz `.csv` dışa aktarma.
- **Görsel Grafikler**: HTML5 Canvas Histogram + IQR sınır kutuları ve Pearson korelasyon ısı haritası.
- **Otomatik ML Kodu**: Veri setindeki hedef sütunu tanıyıp Sınıflandırma / Regresyon için doğrudan çalışabilir `.py` kodu üretir.

Canlı Demo: `https://ardakaya.tr/veridoktoru/`
