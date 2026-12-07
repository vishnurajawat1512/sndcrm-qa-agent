@api @regression @isolation @isolation:reports
Feature: Totals and live-update signals only reflect the franchisee's own activity
  Dashboard counts, client stats and the "jobs last changed" marker that drives live list
  refreshes must not move when the other franchisee gets a new client and job.
  Note: unrelated activity on staging in the same franchisee during the run also moves totals.

  Background:
    Given the shared isolation franchisees are configured

  Scenario Outline: New work in <active> does not change <quiet>'s totals
    Given I record franchisee "<quiet>"'s totals and change marker
    When a new client and job are created in franchisee "<active>"
    Then franchisee "<quiet>"'s totals and change marker should be unchanged
    And franchisee "<active>"'s totals should include the new job

    Examples:
      | active | quiet |
      | B      | A     |
      | A      | B     |
