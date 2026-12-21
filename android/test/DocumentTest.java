package com.buzhongyiqitang.jingfang;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;

// 直接在 JVM 上运行，不依赖设备或测试框架。
public final class DocumentTest {
    private static void check(boolean ok) {
        if (!ok) throw new AssertionError();
    }

    public static void main(String[] args) throws IOException {
        String text = "甘草·桂枝".repeat(7000);
        byte[] data = text.getBytes(StandardCharsets.UTF_8);
        check(new Document("1", "经典经方库.jfgraph", text).mime.equals("application/octet-stream"));
        check(new Document("2", "备份.json", text).mime.equals("application/json"));
        for (String name : new String[]{"../x.jfgraph", "a\\x.json", "a.json.exe", "x\n.json"}) {
            try {
                new Document("3", name, text);
                throw new AssertionError(name);
            } catch (IllegalArgumentException expected) { /* 非工程名。 */ }
        }
        check(Document.matches(new ByteArrayInputStream(data), data));
        check(!Document.matches(new ByteArrayInputStream(data, 0, data.length - 1), data));
        check(!Document.matches(new ByteArrayInputStream(Arrays.copyOf(data, data.length + 1)), data));
        byte[] changed = data.clone();
        changed[16384] ^= 1;
        check(!Document.matches(new ByteArrayInputStream(changed), data));
        System.out.println("OK: project names, MIME, exact, truncated, extended and changed bytes");
    }
}
