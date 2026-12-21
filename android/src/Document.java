package com.buzhongyiqitang.jingfang;

import android.content.ContentResolver;
import android.net.Uri;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

final class Document {
    private static final int LIMIT = 24 * 1024 * 1024;
    final String id, name, mime;
    private final String text;

    Document(String id, String filename, String text) {
        if (filename == null || filename.length() > 140 || !filename.matches("[^/\\\\\\p{Cntrl}]+\\.(jfgraph|json)")
                || text == null || text.isEmpty() || text.length() > LIMIT) {
            throw new IllegalArgumentException();
        }
        this.id = id;
        this.text = text;
        name = filename;
        mime = name.endsWith(".json") ? "application/json" : "application/octet-stream";
    }

    void writeAndCheck(ContentResolver resolver, Uri uri) throws IOException {
        byte[] bytes = text.getBytes(StandardCharsets.UTF_8);
        if (bytes.length > LIMIT) throw new IOException("Oversize");
        try (OutputStream out = resolver.openOutputStream(uri, "wt")) {
            if (out == null) throw new IOException("Cannot write");
            out.write(bytes);
            out.flush();
        }
        // SAF 提供方可能在 close 时才提交，也可能不支持截断；重读时检查到 EOF。
        try (InputStream in = resolver.openInputStream(uri)) {
            if (in == null || !matches(in, bytes)) throw new IOException("Cannot verify");
        }
    }

    static boolean matches(InputStream in, byte[] expected) throws IOException {
        byte[] chunk = new byte[16384];
        int offset = 0;
        int count;
        while ((count = in.read(chunk)) != -1) {
            if (count == 0 || count > expected.length - offset) return false;
            for (int i = 0; i < count; i++) if (chunk[i] != expected[offset++]) return false;
        }
        return offset == expected.length;
    }
}
