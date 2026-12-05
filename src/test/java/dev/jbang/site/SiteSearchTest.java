package dev.jbang.site;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkiverse.roq.testing.RoqAndRoll;
import org.junit.jupiter.api.Test;
import io.restassured.RestAssured;

import static org.hamcrest.Matchers.allOf;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;

/**
 * Site search is Pagefind: it indexes whatever carries data-pagefind-body in the
 * generated HTML, and the same search UI and analytics script is used by the
 * site pages and the documentation (see pagefind.yml).
 */
@QuarkusTest
@RoqAndRoll
public class SiteSearchTest {

    @Test
    public void sitePagesOfferSearchAndAreIndexed() {
        RestAssured.when().get("/")
                .then()
                .log().ifValidationFails()
                .statusCode(200)
                .body(allOf(
                    containsString("<pagefind-modal-trigger"),
                    containsString("<pagefind-modal "),
                    containsString("pagefind/pagefind-component-ui.js"),
                    containsString("assets/search/search.js"),
                    containsString("data-pagefind-body"),
                    not(containsString("docsearch"))
                ));
    }

    @Test
    public void pagesCanOptOutOfTheIndex() {
        // content/usage.html sets `search: false`
        RestAssured.when().get("/usage/")
                .then()
                .log().ifValidationFails()
                .statusCode(200)
                .body(allOf(
                    containsString("<pagefind-modal-trigger"),
                    not(containsString("data-pagefind-body"))
                ));
    }

    @Test
    public void searchAssetsAreServed() {
        RestAssured.when().get("/assets/search/search.js")
                .then()
                .log().ifValidationFails()
                .statusCode(200)
                .body(containsString("search_term"));

        RestAssured.when().get("/assets/search/search.css")
                .then()
                .log().ifValidationFails()
                .statusCode(200);
    }

    /*
     * The documentation is rendered by jbang-antora-ui. If the UI bundle stops
     * marking its content, the docs silently disappear from search.
     */
    @Test
    public void documentationIsIndexedAndUsesTheSharedSearch() {
        RestAssured.when().get("/documentation/jbang/latest/installation.html")
                .then()
                .log().ifValidationFails()
                .statusCode(200)
                .body(allOf(
                    containsString("data-pagefind-body"),
                    containsString("<pagefind-modal-trigger"),
                    containsString("assets/search/search.js"),
                    not(containsString("docsearch"))
                ));
    }

    @Test
    public void documentationReportsToTheSameAnalyticsPropertyAsTheSite() {
        RestAssured.when().get("/documentation/jbang/latest/installation.html")
                .then()
                .log().ifValidationFails()
                .statusCode(200)
                .body(allOf(
                    containsString("gtag('config','G-TNC3Y6H2XY')"),
                    not(containsString("UA-156530423"))
                ));

        RestAssured.when().get("/")
                .then()
                .statusCode(200)
                .body(containsString("G-TNC3Y6H2XY"));
    }
}
