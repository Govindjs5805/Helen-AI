import asyncio
import json
import os
import unittest
from unittest.mock import AsyncMock, patch

from fastapi import HTTPException
from fastapi.testclient import TestClient

import main
from main import (
    CaptionSummary,
    app,
    caption_summary_prompt,
    caption_summary_rate_check,
    caption_summary_with_gemini,
    parse_caption_summary,
)


STUDENT = {'user_id': 'student-1', 'student_id': 'student-1'}
TRANSCRIPT = (
    'The teacher said the exam is on Monday and asked us to bring our notes '
    'and homework to class before the deadline.'
)
HEARING = [{'need_type': 'hearing_impairment'}]
HEARING_AND_ADHD = [{'need_type': 'adhd'}, {'need_type': 'hearing_impairment'}]


def summary_payload() -> dict:
    return {
        'summary': 'The teacher set an exam for Monday. Students must bring notes '
                   'and homework. The deadline comes before class.',
        'key_points': ['Exam on Monday', 'Bring notes', 'Homework is due'],
        'tasks_or_dates': ['Monday: exam', 'Homework before the deadline'],
        'unclear': [],
    }


def summary_result() -> CaptionSummary:
    return CaptionSummary.model_validate(summary_payload())


class CaptionSummaryRouteTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)
        app.dependency_overrides[main.authenticated_student] = lambda: dict(STUDENT)
        main._caption_summary_attempts.clear()

    def tearDown(self):
        app.dependency_overrides.clear()
        main._caption_summary_attempts.clear()

    def post(self, transcript: str = TRANSCRIPT):
        return self.client.post(
            '/ai/caption-summary',
            json={'transcript': transcript, 'language': 'en-IN'},
        )

    def test_route_is_in_openapi_as_json(self):
        schema = app.openapi()['paths']['/ai/caption-summary']['post']
        self.assertIn('application/json', schema['requestBody']['content'])

    def test_without_hearing_need_is_forbidden(self):
        with patch('main.rest_request', AsyncMock(return_value=[{'need_type': 'dyslexia'}])):
            response = self.post()
        self.assertEqual(response.status_code, 403)
        self.assertIn('hearing impairment', response.json()['detail'])

    def test_hearing_plus_another_need_is_allowed(self):
        with patch('main.rest_request', AsyncMock(return_value=HEARING_AND_ADHD)), \
                patch('main.caption_summary_with_gemini', AsyncMock(return_value=summary_result())):
            response = self.post()
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body['key_points'], ['Exam on Monday', 'Bring notes', 'Homework is due'])
        self.assertEqual(body['tasks_or_dates'][0], 'Monday: exam')

    def test_empty_transcript_is_rejected(self):
        with patch('main.rest_request', AsyncMock(return_value=HEARING)):
            response = self.post('')
        self.assertEqual(response.status_code, 422)

    def test_very_short_transcript_is_rejected(self):
        with patch('main.rest_request', AsyncMock(return_value=HEARING)):
            response = self.post('Too short to summarise.')
        self.assertEqual(response.status_code, 422)
        self.assertIn('too short', response.json()['detail'])

    def test_overlong_transcript_is_rejected(self):
        with patch('main.rest_request', AsyncMock(return_value=HEARING)):
            response = self.post('word ' * 4500)
        self.assertEqual(response.status_code, 422)

    def test_eleventh_request_in_the_window_returns_429(self):
        with patch('main.rest_request', AsyncMock(return_value=HEARING)), \
                patch('main.caption_summary_with_gemini', AsyncMock(return_value=summary_result())):
            for _ in range(10):
                self.assertEqual(self.post().status_code, 200)
            response = self.post()
        self.assertEqual(response.status_code, 429)
        self.assertIn('10 summaries', response.json()['detail'])


class CaptionSummaryParsingTests(unittest.TestCase):
    def test_parses_and_cleans_a_valid_answer(self):
        payload = summary_payload()
        payload['key_points'] = ['  Exam on Monday  ', '', 'Bring notes']
        payload['unclear'] = ['  A name  ']
        result = parse_caption_summary(f"```json\n{json.dumps(payload)}\n```")
        self.assertEqual(result.key_points, ['Exam on Monday', 'Bring notes'])
        self.assertEqual(result.unclear, ['A name'])
        self.assertIn('Monday', result.summary)

    def test_drops_extra_key_points_beyond_seven(self):
        payload = summary_payload()
        payload['key_points'] = [f'Point {index}' for index in range(12)]
        result = parse_caption_summary(json.dumps(payload))
        self.assertEqual(len(result.key_points), 7)

    def test_rejects_missing_summary(self):
        with self.assertRaises(ValueError):
            parse_caption_summary('{"key_points": ["One"]}')

    def test_rejects_non_object_json(self):
        with self.assertRaises(ValueError):
            parse_caption_summary('["not", "an", "object"]')

    def test_rejects_broken_json(self):
        with self.assertRaises(ValueError):
            parse_caption_summary('{not json')


class FakeResponse:
    status_code = 200
    is_error = False

    def json(self):
        return {'candidates': [{'content': {'parts': [{'text': 'not json'}]}}]}


class FakeClient:
    calls = 0

    def __init__(self, *args, **kwargs):
        pass

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc_info):
        return False

    async def post(self, *args, **kwargs):
        FakeClient.calls += 1
        return FakeResponse()


class CaptionSummaryGeminiTests(unittest.TestCase):
    def test_invalid_output_retries_once_then_returns_502(self):
        FakeClient.calls = 0
        with patch.dict(os.environ, {'GEMINI_API_KEY': 'test-key'}, clear=False), \
                patch('main.httpx.AsyncClient', FakeClient), \
                patch('main.asyncio.sleep', AsyncMock()):
            with self.assertRaises(HTTPException) as caught:
                asyncio.run(caption_summary_with_gemini(TRANSCRIPT, 'en-IN'))
        self.assertEqual(caught.exception.status_code, 502)
        self.assertEqual(FakeClient.calls, 2)

    def test_prompt_prevents_invention_and_treats_transcript_as_untrusted(self):
        prompt = caption_summary_prompt('ml-IN')
        self.assertIn('Never invent', prompt)
        self.assertIn('untrusted content', prompt)
        self.assertIn('no Markdown', prompt)
        self.assertIn('tasks_or_dates', prompt)
        self.assertIn('3 to 5', prompt)
        self.assertIn('Malayalam', prompt)


class CaptionSummaryRateLimitTests(unittest.TestCase):
    def setUp(self):
        main._caption_summary_attempts.clear()

    def tearDown(self):
        main._caption_summary_attempts.clear()

    def test_eleventh_request_in_window_is_blocked(self):
        for index in range(10):
            caption_summary_rate_check('user-1', now=100.0 + index)
        with self.assertRaises(HTTPException) as caught:
            caption_summary_rate_check('user-1', now=110.0)
        self.assertEqual(caught.exception.status_code, 429)

    def test_window_expiry_allows_new_requests(self):
        for index in range(10):
            caption_summary_rate_check('user-2', now=100.0 + index)
        caption_summary_rate_check('user-2', now=100.0 + 10 * 60 + 1)


if __name__ == '__main__':
    unittest.main()
