package dev.jbang.site;

import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.everyItem;
import static org.hamcrest.Matchers.greaterThanOrEqualTo;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.notNullValue;

import org.junit.jupiter.api.Test;

import io.quarkiverse.roq.testing.RoqAndRoll;
import io.quarkus.test.junit.QuarkusTest;
import io.restassured.RestAssured;
import io.restassured.parsing.Parser;

/**
 * data/factoids.yaml is rendered to /factoids.json for the leaking-logo easter egg.
 */
@QuarkusTest
@RoqAndRoll
public class FactoidsTest {

    @Test
    public void testFactoidsJsonIsValid() {
        RestAssured.when().get("/factoids.json")
                .then()
                .using().defaultParser(Parser.JSON)
                .log().ifValidationFails()
                .statusCode(200)
                .body("$", hasSize(greaterThanOrEqualTo(10)))
                .body("text", everyItem(notNullValue()));
    }

    @Test
    public void testFactoidsAreJsonEscaped() {
        // the shebang factoid contains double quotes; they must be JSON escaped, not HTML escaped
        RestAssured.when().get("/factoids.json")
                .then()
                .log().ifValidationFails()
                .statusCode(200)
                .body(containsString("\\\"$0\\\""))
                .body(not(containsString("&quot;")))
                .body(not(containsString("&lt;code")));
    }
}
