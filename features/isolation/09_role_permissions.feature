@api @regression @isolation @isolation:roles
Feature: Roles inside a franchisee only do what their permissions allow
  The shared user is a Dispatcher in A: Dispatch may view the Price Book but not edit it.
  The edit attempt re-submits the item's current values, so nothing changes if it is allowed.

  Background:
    Given the shared isolation franchisees are configured

  Scenario: Dispatcher can read but not edit the Price Book
    Then the Price Book should be readable but not editable for the "shared" identity in franchisee "A"
