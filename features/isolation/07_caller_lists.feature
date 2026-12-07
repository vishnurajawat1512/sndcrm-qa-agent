@api @regression @isolation @isolation:messaging
Feature: Do Not Call and blocked-caller lists belong to one franchisee
  Adding a number to one franchisee's Do Not Call or blocked list must not add it to, or block
  calls in, the other franchisee. Entries are removed after each scenario.

  Background:
    Given the shared isolation franchisees are configured

  Scenario Outline: <owner>'s Do Not Call entry stays in <owner>
    When franchisee "<owner>" adds an unused number to its "dnd" caller list
    Then only franchisee "<owner>"'s caller list should contain that number
    And outbound calls to that number should be blocked only in franchisee "<owner>"

    Examples:
      | owner |
      | A     |
      | B     |

  Scenario Outline: <owner>'s blocked caller stays in <owner>
    When franchisee "<owner>" adds an unused number to its "blocked" caller list
    Then only franchisee "<owner>"'s caller list should contain that number

    Examples:
      | owner |
      | A     |
      | B     |
