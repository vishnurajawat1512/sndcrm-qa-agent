@ui @integrity
Feature: UI integrity sweep
  Catches broken inputs/buttons, logo changes and copy changes on every main page.
  First run records baselines under baselines/<env>/; later runs compare against them.

  Background:
    Given I am logged in as "admin"

  Scenario Outline: <page> page is intact
    Given I open the "<page>" page
    Then all inputs and buttons on the "<page>" page should be functional
    And the visible text on the "<page>" page should match the baseline
    And the brand logo should be intact

    Examples:
      | page          |
      | Jobs          |
      | Clients       |
      | Service Areas |
      | Team          |
      | Schedule      |
      | Timesheets    |
