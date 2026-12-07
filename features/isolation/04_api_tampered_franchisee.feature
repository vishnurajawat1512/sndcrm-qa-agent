@api @regression @isolation @isolation:api
Feature: Naming the other franchisee in a request does not return its data
  Lists, searches, reports and totals take a franchiseeId argument. Replacing it with the other
  franchisee's ID while working in your own must not return the other franchisee's records or
  figures. Totals are compared with what each franchisee genuinely returns.

  Background:
    Given the shared isolation franchisees are configured
    And each franchisee has isolation fixtures created through the API

  Scenario Outline: <identity> working in <own> names <target> as the franchiseeId
    When the "<identity>" identity works in franchisee "<own>"
    Then requests that name franchisee "<target>" as the franchiseeId should return none of its data:
      | operation                      |
      | listJobsByFranchisee           |
      | listClientsByFranchisee        |
      | getServiceAreasByFranchiseeId  |
      | globalSearch                   |
      | getJobsReport                  |
      | getFranchiseeUsers             |
      | getNotesByJob                  |
      | getCallRecordsByFranchisee     |
      | getChats                       |
      | listItemsByFranchisee          |
      | getJobStatusSummary            |
      | getAllClientsStatsByFranchisee |
      | jobsLastChangedAt              |
      | getInvoiceStats                |
      | getAccountSettings             |

    Examples: Shared user (Dispatcher in A, Manager in B)
      | identity | own | target |
      | shared   | A   | B      |
      | shared   | B   | A      |

    Examples: Franchisee admin of both
      | identity | own | target |
      | admin    | A   | B      |
      | admin    | B   | A      |

    @single-tenant-user
    Examples: User who belongs to only one franchisee
      | identity      | own | target |
      | single-tenant | A   | B      |
      | single-tenant | B   | A      |
