package dev.jbang.site;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkiverse.roq.testing.RoqAndRoll;
import org.junit.jupiter.api.Test;
import io.restassured.RestAssured;

import static org.hamcrest.Matchers.allOf;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;

@QuarkusTest
@RoqAndRoll
public class JBangSiteTest {

    @Test
    public void testTree() {
        RestAssured.when().get("/tree")
                .then()
                .log().ifValidationFails()
                .statusCode(200)
                .body(containsString(
                    "Thanks to Milen Dyankov"
                ));
    }

    @Test
    public void testDocumentation() {
        RestAssured.when().get("/documentation")
                .then()
                .log().ifValidationFails()
                .statusCode(200);
    }

    @Test
    public void testFail() {
        RestAssured.when().get("/documentation")
                .then()
                .log().ifValidationFails()
                .statusCode(200)
                .body(containsString(
                    "The page you requested has been relocated to"
                ));
    }

    /* 
     * Tests added as it broke when migrating to Quarkus ROQ new versions.
     */
    @Test
    public void testDocumentationStyles() {
        RestAssured.when().get("/documentation/_/css/site.css")
                .then()
                .log().ifValidationFails()
                .statusCode(200);

        RestAssured.when().get("/documentation/_/js/site.js")
                .then()
                .log().ifValidationFails()
                .statusCode(200);

        RestAssured.when().get("/documentation/_/js/sitenotfound.js")
                .then()
                .log().ifValidationFails()
                .statusCode(404);


    }

    @Test
    public void testLaunchPageDownloads() {
        RestAssured.when().get("/launch")
                .then()
                .log().ifValidationFails()
                .statusCode(200)
                .body(allOf(
                    // without JavaScript there is still a working link to all downloads
                    containsString("href=\"https://github.com/jbangdev/jbang-launch#readme\""),
                    // the old link pointed at the wrong GitHub org
                    not(containsString("github.com/jbang/jbang-launch")),
                    containsString("src=\"/assets/js/launch-download.js\"")));

        RestAssured.when().get("/assets/js/launch-download.js")
                .then()
                .log().ifValidationFails()
                .statusCode(200)
                .body(containsString("pickJBangLaunchDownloads"));
    }

    /*
     * SignPath Foundation, which signs the Windows binaries, requires a code signing policy
     * that is reachable from the home page and the download page.
     */
    @Test
    public void testCodeSigningPolicy() {
        RestAssured.when().get("/code-signing-policy")
                .then()
                .log().ifValidationFails()
                .statusCode(200)
                .body(allOf(
                    containsString("Code signing policy"),
                    containsString("Free code signing provided by"),
                    containsString("href=\"https://signpath.io\""),
                    containsString("certificate by"),
                    containsString("href=\"https://signpath.org\""),
                    containsString("Committers and reviewers"),
                    containsString("Approvers"),
                    containsString("id=\"privacy-policy\""),
                    containsString("JBANG_NO_VERSION_CHECK")));

        for (String page : new String[] { "/", "/download" }) {
            RestAssured.when().get(page)
                    .then()
                    .log().ifValidationFails()
                    .statusCode(200)
                    // the footer link is relative to the page, like the other links on the site
                    .body(containsString("code-signing-policy/\">Code signing policy</a>"));
        }
    }
}
