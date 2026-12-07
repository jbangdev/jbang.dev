package dev.jbang.site;

import io.quarkus.qute.TemplateExtension;
import io.vertx.core.json.Json;

/**
 * Qute has no JSON escaping, so templates that render JSON (e.g. content/factoids.qute.json)
 * use {@code {value.toJson.raw}} to get a correctly encoded value.
 */
@TemplateExtension
public class JsonExtensions {

    public static String toJson(Object value) {
        return Json.encode(value);
    }
}
