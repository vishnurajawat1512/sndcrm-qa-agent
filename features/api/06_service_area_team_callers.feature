@api @regression
Feature: Service areas, subcontractors and caller lists can be maintained through the API
  Background:
    Given a service area exists for zip "90012"

  Scenario: A service area is found by its ZIP code
    Then searching service areas by ZIP code "90012" should return it

  Scenario: A service area can be renamed and disabled
    When I rename the service area and disable it via the API
    Then reading the service area by ID should show the new name and that it is disabled

  Scenario: A subcontractor can be added, given capacity and deactivated
    When I add a subcontractor via the API
    Then the subcontractor should be listed as assignable to jobs
    When I set the subcontractor’s daily job capacity to 4 in the service area
    Then the subcontractor should have daily capacity 4 in that service area
    When I deactivate the subcontractor
    Then the subcontractor should no longer be assignable to jobs

  Scenario: A Do Not Call number blocks outbound calls until it is removed
    When I add an unused number to the "dnd" caller list
    Then the "dnd" caller list should contain that number
    And an outbound call to that number should be blocked
    When I remove the number from the caller list
    Then the "dnd" caller list should omit that number
    And an outbound call to that number should be allowed

  Scenario: A blocked caller can be added and removed
    When I add an unused number to the "blocked" caller list
    Then the "blocked" caller list should contain that number
    When I remove the number from the caller list
    Then the "blocked" caller list should omit that number
