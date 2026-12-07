@api @regression @isolation @isolation:super-admin
Feature: Super Admin data is only available to Super Admin
  Franchisee users - whatever franchisee they select - must not get platform-wide data
  (franchisee directory, platform metrics, phone inventory, notifications, activity feed).
  Super Admin must see both test franchisees where intended.

  Background:
    Given the shared isolation franchisees are configured

  Scenario Outline: <identity> working in <own> cannot use Super Admin operations
    When the "<identity>" identity works in franchisee "<own>"
    Then platform operations should be denied:
      | operation                   |
      | platformListFranchisees     |
      | platformDashboardMetrics    |
      | platformListPhoneNumbers    |
      | platformActivityFeed        |
      | platformListNotifications   |
      | platformGetFranchiseeStats  |
      | platformListFranchiseeUsers |

    Examples:
      | identity | own |
      | shared   | A   |
      | shared   | B   |
      | admin    | A   |
      | admin    | B   |

    @single-tenant-user
    Examples:
      | identity      | own |
      | single-tenant | A   |
      | single-tenant | B   |

  Scenario: Super Admin sees every test franchisee in the platform directory
    Then the Super Admin should see both test franchisees in the platform directory
