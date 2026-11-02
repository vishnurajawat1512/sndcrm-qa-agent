@ui @regression @serviceArea
Feature: Service areas
  Admin defines where the business operates: a named area with zip codes, a drawn
  boundary and a timezone (Los Angeles by default, derived from the zip code).

  Background:
    Given I am logged in as "admin"

  @smoke
  Scenario: Add a new service area with zip codes, a drawn area and the default timezone
    Given I open the "Service Areas" page
    When I start adding a new service area
    And I enter a unique service area name
    And I search zip code "90012" on the map
    Then the timezone should default to "America/Los_Angeles" and be locked
    When I choose the color "Blue"
    And I draw the service area on the map
    And I extract the zip codes in the drawn area
    Then the extracted zip codes should include "90012"
    When I remove one of the extracted zip codes other than "90012"
    Then the removed zip code should no longer be listed
    When I save the service area
    Then the service area should be listed and enabled with its zip codes
    And the service area should exist via the API with timezone "America/Los_Angeles"
    And no backend errors should have occurred

  Scenario: A service area can be found by name in the list
    Given a service area exists for zip "90012"
    And I open the "Service Areas" page
    When I search the service areas list for that service area
    Then the service area should be listed and enabled with zip "90012"

  Scenario: Disable a service area from the list
    Given a service area exists for zip "90012"
    And I open the "Service Areas" page
    When I search the service areas list for that service area
    And I disable the service area from the list
    Then the service area should be disabled via the API

  @negative
  Scenario: A service area cannot be created without details
    Given I open the "Service Area Form" page
    When I submit the service area form without any details
    Then the service area should not be created

  @integrity
  Scenario: Service area form UI is intact
    Given I open the "Service Area Form" page
    Then the "Service Area Form" page UI should be intact
    And the page should satisfy requirement "service-area-form"
