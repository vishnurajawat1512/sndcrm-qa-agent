@api @smoke @auth
Feature: Authentication API

  Scenario: Login returns an access token and franchisee
    When I call the login API as "admin"
    Then the API response status should be 200
    And the response should contain an access token and franchisee id
    And the API should respond within 5000 ms

  Scenario: Current user carries job permissions
    Given I have an API session as "admin"
    When I request the current user
    Then the API response status should be 200
    And the current user should have the permission "JOBS_CREATE"

  @negative
  Scenario: Wrong password is rejected
    When I call the login API as "admin" with password "definitely-wrong-123"
    Then the API response status should be a client error
    And the response should not contain an access token
