@ui @regression @client
Feature: Clients
  Clients can be created from the Clients section or from the "Create new" menu.
  The mobile number is mandatory and unique; city, region and country are auto-filled from the address.

  Background:
    Given I am logged in as "admin"
    And a service area exists for zip "90012"

  @smoke
  Scenario: Create a client from the Clients section with an auto-filled address
    Given I open the "Clients" page
    When I start creating a client from the clients section
    And I fill the client contact details with a unique mobile number
    And I select the client address from suggestions
    Then city, region and country should be auto-filled for zip "90012"
    When I select the new service area as service location
    And I save the client
    Then the client should be saved
    And the client should be listed by its mobile number
    And no backend errors should have occurred

  Scenario: Client form is reachable from the "Create new" menu
    Given I open the "Jobs" page
    When I start creating a client from the "Create new" menu
    Then the page should satisfy requirement "client-form"

  @negative
  Scenario: Mobile number is mandatory
    Given I open the "Client Form" page
    When I fill the client contact details without a mobile number
    And I select the client address from suggestions
    And I select the new service area as service location
    And I save the client
    Then the client should not be saved because the mobile number is required

  @negative
  # Open bug SCRUM-477 (1 Dec 2026).
  Scenario: Mobile number must be unique
    Given a client already exists with a known mobile number
    And I open the "Client Form" page
    When I fill the client contact details reusing that mobile number
    And I select the client address from suggestions
    And I select the new service area as service location
    And I save the client
    Then the client should be rejected as a duplicate mobile number

  Scenario: Find an existing client by name in the Clients list
    Given a client already exists with a known mobile number
    And I open the "Clients" page
    When I search the clients list by that client's last name
    Then the existing client should be listed with its mobile number

  Scenario: Global search finds a client by mobile number
    Given a client already exists with a known mobile number
    And I open the "Clients" page
    When I search globally for that client's mobile number
    Then the existing client should appear in the global search results

  @integrity
  Scenario: Client form UI is intact
    Given I open the "Client Form" page
    Then the "Client Form" page UI should be intact
