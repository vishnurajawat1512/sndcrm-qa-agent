@ui @smoke @noauth @login
Feature: Login
  Admin, dispatch and manager users sign in with e-mail and password.

  Scenario: Admin logs in and lands on the dashboard
    Given I am on the login page
    When I log in as "admin"
    Then I should land on the dashboard
    And the brand logo should be intact

  @integrity
  Scenario: Login page UI is intact
    Given I am on the login page
    Then the "Login" page UI should be intact
    And the page should satisfy requirement "login"

  Scenario: Password can be revealed
    Given I am on the login page
    When I toggle password visibility
    Then the password should be shown as plain text

  @negative
  Scenario: Wrong password is rejected
    Given I am on the login page
    When I log in as "admin" with password "definitely-wrong-123"
    Then the login should be rejected

  @negative
  Scenario: Empty login form asks for email and password
    Given I am on the login page
    When I submit the login form without credentials
    Then the login form should require a valid email and a password

  @negative
  Scenario: Malformed email and short password are rejected before sign-in
    Given I am on the login page
    When I submit the login form with email "not-an-email" and password "abc"
    Then the login form should reject the email format and the short password

  Scenario: Forgot password link opens the reset page
    Given I am on the login page
    When I follow the forgot password link
    Then the forgot password page should be displayed
