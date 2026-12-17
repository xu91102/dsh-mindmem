"""One project in this cohort always uses one pristine source and one check profile."""
import unittest

from audit import validate_edits


def store(project, proposed, edit, verdict):
    return {'project': project, 'rows': [
        {'attempts': [{'proposed': proposed, 'edit': edit, 'verdict': verdict}]},
    ]}


class EditAuditTest(unittest.TestCase):
    def test_accepts_equivalent_proposals_and_scopes_checks_per_project(self):
        validate_edits([store('one', 'long', 'short', 'passed'), store('one', 'short', 'short', 'passed'),
                        store('two', 'short', 'short', 'regression failed'), store('one', None, None, 'invalid edit')])

    def test_rejects_conflicting_outcomes_across_arms_or_trials(self):
        with self.assertRaises(AssertionError):
            validate_edits([store('one', 'long', 'short', 'passed'), store('one', 'short', 'short', 'regression failed')])

    def test_rejects_multiple_edits_for_the_same_proposal(self):
        with self.assertRaises(AssertionError):
            validate_edits([store('one', 'long', 'first', 'passed'), store('one', 'long', 'other', 'passed')])

    def test_an_empty_edit_cannot_pass(self):
        with self.assertRaises(AssertionError):
            validate_edits([store('one', None, None, 'passed')])
