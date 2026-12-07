@ui @api @regression @isolation @role:admin
Feature: Service area boundary isolation
  Franchisees A and B can serve the same ZIP code without sharing service-area records or
  geofence data. These scenarios use the staging memberships configured in .env.

  Scenario Outline: Draw matching ZIP-code boundaries independently for both franchisees
    Given the shared isolation franchisees are configured
    And I am logged in as "admin"
    When I create a service area around ZIP code "<zip>" in both franchisees
    Then each franchisee should see only its own service area and valid polygon boundary for ZIP "<zip>"
    And no backend errors should have occurred

    Examples:
      | zip   |
      | 90012 |
