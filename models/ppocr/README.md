# PaddleOCR PP-OCRv6 small (reconocimiento de texto, ONNX)

- `rec.onnx`: modelo de reconocimiento de una línea **PP-OCRv6_small_rec** de [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) (Apache-2.0), exportado a ONNX (copia de `onnxocr/models/ppocrv6/small/rec/rec.onnx` del paquete [onnxocr](https://pypi.org/project/onnxocr/) 4.0.0).
- `dict.txt`: su diccionario (`ppocrv6_dict.txt`): chino simplificado y tradicional, kana, latino y símbolos (sin hangul).
- Entrada `[1, 3, 48, W]` en -1..1; salida CTC `[1, T, clases]` (clase 0 = blank, luego el diccionario y al final el espacio). Ver `js/paddle-rec.js`.

Se descarga solo al leer capturas (~21 MB, queda en la caché del navegador). onnxruntime-web se carga desde jsDelivr.
