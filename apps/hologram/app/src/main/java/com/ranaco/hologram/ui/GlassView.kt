package com.ranaco.hologram.ui

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Color
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import androidx.core.net.toUri
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebMessagePortCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewClientCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.ranaco.hologram.track.FoldGlass
import com.ranaco.hologram.track.Glass
import com.ranaco.hologram.track.GlassPoint
import java.util.Locale

/** Where the app's own files are served to its web view: a secure origin of its own, never the open web. */
private const val ORIGIN = "https://appassets.androidplatform.net"
private const val PAGE = "$ORIGIN/assets/viewer/hologram.html"

/**
 * The link to Bench's page in the web view: the glass's size and your eye, sent over a message port the page is
 * handed once it has loaded (apps/web/src/hologram/main.ts says what it takes). Called from any thread.
 */
class GlassLink {
    private val main = Handler(Looper.getMainLooper())
    private var port: WebMessagePortCompat? = null
    private var ready = false
    /** The last layout sent, sent again whenever the page is (re)connected. */
    private var layout: String? = null

    /** One window: the drawing is a single glass. */
    fun glass(glass: Glass) = layout(String.format(Locale.ROOT, """{"t":"glass","width":%.3f,"height":%.3f}""", glass.width, glass.height))

    /** Half-folded: the drawing covers both halves, the fold open `angle` degrees. */
    fun fold(fold: FoldGlass, angle: Float) = layout(
        String.format(
            Locale.ROOT,
            """{"t":"fold","width":%.3f,"top":%.3f,"bottom":%.3f,"angle":%.2f,"topEnd":%.5f,"bottomStart":%.5f}""",
            fold.top.width, fold.top.height, fold.bottomHeight, angle, fold.topEnd, fold.bottomStart,
        ),
    )

    private fun layout(message: String) {
        main.post {
            layout = message
            send(message)
        }
    }

    /** Your eye, and how fast it's moving (mm/s), so the page can carry it on smoothly until the next. */
    fun eye(eye: GlassPoint?, speed: GlassPoint?) {
        val v = speed ?: GlassPoint(0.0, 0.0, 0.0)
        main.post {
            send(
                if (eye == null) {
                    """{"t":"lost"}"""
                } else {
                    String.format(Locale.ROOT, """{"t":"eye","x":%.2f,"y":%.2f,"z":%.2f,"vx":%.1f,"vy":%.1f}""", eye.x, eye.y, eye.z, v.x, v.y)
                },
            )
        }
    }

    /** Hands the page its port, once it has loaded. */
    fun connect(view: WebView) {
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_PORT_CLOSE)) port?.close()
        port = null
        ready = false
        // Every web view from the last several years has all of these; an older one draws the room, unmoving.
        if (WebViewFeature.isFeatureSupported(WebViewFeature.CREATE_WEB_MESSAGE_CHANNEL) && WebViewFeature.isFeatureSupported(WebViewFeature.POST_WEB_MESSAGE)) {
            val (mine, theirs) = WebViewCompat.createWebMessageChannel(view)
            if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_PORT_SET_MESSAGE_CALLBACK)) {
                mine.setWebMessageCallback(
                    object : WebMessagePortCompat.WebMessageCallbackCompat() {
                        override fun onMessage(port: WebMessagePortCompat, message: WebMessageCompat?) {
                            if (message?.data?.contains("\"ready\"") != true) return
                            ready = true
                            layout?.let(::send)
                        }
                    },
                )
            }
            port = mine
            // (Asked again, as Android's lint reads only the first of the two above.)
            if (WebViewFeature.isFeatureSupported(WebViewFeature.POST_WEB_MESSAGE)) {
                WebViewCompat.postWebMessage(view, WebMessageCompat("bench-hologram", arrayOf(theirs)), ORIGIN.toUri())
            }
        } else {
            Log.w(TAG, "this web view can't pass messages: the page won't follow your eye")
        }
    }

    private fun send(text: String) {
        if (ready && WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_PORT_POST_MESSAGE)) port?.postMessage(WebMessageCompat(text))
    }

    private companion object {
        const val TAG = "GlassLink"
    }
}

/**
 * The web view Bench's page is drawn in, its files served from the app's own (WebViewAssetLoader, the way Android
 * recommends: no file:// access at all). If its drawing process dies (the system wanting the memory back, say),
 * `gone` is called: this web view can't be used again, so make a new one.
 */
// JavaScript runs only the app's own page, served from its own files: nothing from the web is ever loaded.
@SuppressLint("SetJavaScriptEnabled")
fun glassView(context: Context, link: GlassLink, gone: () -> Unit): WebView {
    val files = WebViewAssetLoader.Builder().addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(context)).build()
    return WebView(context).apply {
        setBackgroundColor(Color.BLACK)
        settings.javaScriptEnabled = true
        settings.allowFileAccess = false
        settings.allowContentAccess = false
        webViewClient = object : WebViewClientCompat() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? = files.shouldInterceptRequest(request.url)

            override fun onPageFinished(view: WebView, url: String?) {
                link.connect(view)
            }

            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                Log.w("GlassView", "the page's drawing process went (crashed: ${detail.didCrash()})")
                gone()
                return true
            }
        }
        loadUrl(PAGE)
    }
}
