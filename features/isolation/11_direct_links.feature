@ui @regression @isolation @isolation:links
Feature: Direct links to the other franchisee's records do not show its data
  Job numbers are per franchisee, so the same number can exist in A and B. Opening a link to the
  other franchisee's job must show "not found"/"no access" - or, for a user who belongs to both,
  move them into the owning franchisee with that franchisee's role - never the other
  franchisee's data under the current franchisee or role.

  Background:
    Given the shared isolation franchisees are configured
    And each franchisee has isolation fixtures created through the API
    And I am logged in as "admin"
    When I sign into staging as the shared franchisee user

  Scenario Outline: Working in <own>, open <target>'s job by number and by link
    Then opening franchisee "<target>"'s job number under franchisee "<own>" should not show its data
    And opening franchisee "<target>"'s job link while franchisee "<own>" is selected should not show its data under "<own>"'s role

    Examples:
      | own | target |
      | A   | B      |
      | B   | A      |
