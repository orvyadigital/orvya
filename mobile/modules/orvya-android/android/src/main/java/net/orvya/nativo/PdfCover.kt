package net.orvya.nativo

import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.ParcelFileDescriptor
import java.io.File
import java.io.FileOutputStream

/** Uma página comprida demais viraria uma imagem que não cabe na memória. */
private const val MAX_RATIO = 3

/** Desenha a primeira página do PDF em JPEG. Um arquivo protegido ou estragado dá erro, e a tela mostra só o cartão dele. */
internal fun writePdfCover(source: String, target: String, width: Int): Int =
  ParcelFileDescriptor.open(fileOf(source), ParcelFileDescriptor.MODE_READ_ONLY).use { descriptor ->
    PdfRenderer(descriptor).use { pdf ->
      pdf.openPage(0).use { page ->
        val height = (width.toLong() * page.height / page.width).toInt().coerceIn(1, width * MAX_RATIO)
        val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
        bitmap.eraseColor(Color.WHITE)
        page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
        FileOutputStream(fileOf(target)).use { bitmap.compress(Bitmap.CompressFormat.JPEG, 85, it) }
        bitmap.recycle()
      }
      pdf.pageCount
    }
  }

/** O endereço de um arquivo do app (`file://…`), com os acentos e espaços do nome. */
private fun fileOf(address: String) = File(requireNotNull(Uri.parse(address).path))
