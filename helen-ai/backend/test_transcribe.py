import asyncio
import json
import os
import unittest
from unittest.mock import AsyncMock, patch

from fastapi import HTTPException
from fastapi.testclient import TestClient

import main
from main import (
    MAX_TRANSCRIBE_BYTES,
    TranscriptResult,
    app,
    parse_transcript_response,
    parse_transcript_time,
    transcribe_with_gemini,
    transcript_mime_type,
    transcript_prompt,
    transcription_rate_check,
)


AUDIO_BYTES = b'RIFF' + b'\x00' * 40
STUDENT = {'user_id': 'student-1', 'student_id': 'student-1'}


def result_payload() -> dict:
    return {
        'language': 'en',
        'segments': [
            {
                'start_seconds': 0.0,
                'speaker': None,
                'text': 'Hello [unclear].',
                'is_sound_cue': False,
            },
        ],
        'summary': 'A short greeting.',
        'key_points': ['A greeting'],
        'uncertain': ['One word'],
    }


class TranscribeRouteTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)
        app.dependency_overrides[main.authenticated_student] = lambda: dict(STUDENT)
        main._transcription_attempts.clear()

    def tearDown(self):
        app.dependency_overrides.clear()
        main._transcription_attempts.clear()

    def post(self, data=None, files=None):
        fields = {'language': 'en', 'start_offset_seconds': '0'}
        fields.update(data or {})
        upload = files or {'file': ('clip.wav', AUDIO_BYTES, 'audio/wav')}
        return self.client.post('/ai/transcribe', data=fields, files=upload)

    def test_route_is_in_openapi_as_multipart(self):
        schema = app.openapi()['paths']['/ai/transcribe']['post']
        self.assertIn('multipart/form-data', schema['requestBody']['content'])

    def test_without_hearing_need_is_forbidden(self):
        with patch('main.rest_request', AsyncMock(return_value=[{'need_type': 'dyslexia'}])):
            response = self.post()
        self.assertEqual(response.status_code, 403)
        self.assertIn('hearing impairment', response.json()['detail'])

    def test_hearing_plus_another_need_is_allowed(self):
        needs = [{'need_type': 'adhd'}, {'need_type': 'hearing_impairment'}]
        result = TranscriptResult.model_validate(result_payload())
        with patch('main.rest_request', AsyncMock(return_value=needs)), \
                patch('main.transcribe_with_gemini', AsyncMock(return_value=result)):
            response = self.post()
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body['segments'][0]['text'], 'Hello [unclear].')
        self.assertEqual(body['summary'], 'A short greeting.')
        self.assertEqual(body['key_points'], ['A greeting'])

    def test_unsupported_file_type_is_rejected(self):
        with patch('main.rest_request', AsyncMock(return_value=[{'need_type': 'hearing_impairment'}])):
            response = self.post(files={'file': ('notes.txt', b'hello', 'text/plain')})
        self.assertEqual(response.status_code, 422)

    def test_oversized_upload_is_rejected(self):
        big = b'\x00' * (MAX_TRANSCRIBE_BYTES + 1)
        with patch('main.rest_request', AsyncMock(return_value=[{'need_type': 'hearing_impairment'}])):
            response = self.post(files={'file': ('big.wav', big, 'audio/wav')})
        self.assertEqual(response.status_code, 422)
        self.assertIn('10 MB', response.json()['detail'])

    def test_unsupported_language_is_rejected(self):
        with patch('main.rest_request', AsyncMock(return_value=[{'need_type': 'hearing_impairment'}])):
            response = self.post(data={'language': 'fr'})
        self.assertEqual(response.status_code, 422)

    def test_eleventh_request_in_the_window_returns_429(self):
        needs = [{'need_type': 'hearing_impairment'}]
        result = TranscriptResult.model_validate(result_payload())
        with patch('main.rest_request', AsyncMock(return_value=needs)), \
                patch('main.transcribe_with_gemini', AsyncMock(return_value=result)):
            for _ in range(10):
                self.assertEqual(self.post().status_code, 200)
            response = self.post()
        self.assertEqual(response.status_code, 429)


class TranscriptTimeTests(unittest.TestCase):
    def test_parses_minutes_and_seconds(self):
        self.assertEqual(parse_transcript_time('01:05'), 65.0)

    def test_parses_hours_minutes_and_seconds(self):
        self.assertEqual(parse_transcript_time('1:02:03'), 3723.0)

    def test_parses_plain_seconds(self):
        self.assertEqual(parse_transcript_time('12.5'), 12.5)
        self.assertEqual(parse_transcript_time(8), 8.0)

    def test_clamps_negative_values(self):
        self.assertEqual(parse_transcript_time(-4), 0.0)

    def test_rejects_unreadable_values(self):
        self.assertIsNone(parse_transcript_time('not a time'))
        self.assertIsNone(parse_transcript_time('1:2:3:4'))
        self.assertIsNone(parse_transcript_time(None))


class TranscriptParsingTests(unittest.TestCase):
    def test_adds_offset_sorts_and_drops_empty_segments(self):
        payload = {
            'language': 'hi',
            'segments': [
                {'start': '00:30', 'speaker': 'Speaker 1', 'text': 'Second', 'is_sound_cue': False},
                {'start': '00:05', 'speaker': None, 'text': '   ', 'is_sound_cue': False},
                {'start': '00:10', 'speaker': None, 'text': 'First', 'is_sound_cue': False},
            ],
            'summary': 'Two lines.',
            'key_points': [' One ', '   '],
            'uncertain': [' Possibly a name '],
        }
        result = parse_transcript_response(json.dumps(payload), 60)
        self.assertEqual([segment.text for segment in result.segments], ['First', 'Second'])
        self.assertEqual(result.segments[0].start_seconds, 70.0)
        self.assertEqual(result.segments[1].start_seconds, 90.0)
        self.assertEqual(result.key_points, ['One'])
        self.assertEqual(result.uncertain, ['Possibly a name'])

    def test_strips_json_code_fences(self):
        payload = {
            'language': 'en',
            'segments': [{'start': '00:01', 'text': 'Hi', 'is_sound_cue': False}],
            'summary': 'A greeting.',
            'key_points': [],
            'uncertain': [],
        }
        result = parse_transcript_response(f"```json\n{json.dumps(payload)}\n```")
        self.assertEqual(result.segments[0].text, 'Hi')

    def test_rejects_invalid_segment_time(self):
        payload = {
            'language': 'en',
            'segments': [{'start': 'later', 'text': 'Hi', 'is_sound_cue': False}],
            'summary': 'A greeting.',
            'key_points': [],
            'uncertain': [],
        }
        with self.assertRaises(ValueError):
            parse_transcript_response(json.dumps(payload))

    def test_rejects_non_object_json(self):
        with self.assertRaises(ValueError):
            parse_transcript_response('["not", "an", "object"]')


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


class TranscriptGeminiTests(unittest.TestCase):
    def test_invalid_output_retries_once_then_returns_502(self):
        FakeClient.calls = 0
        with patch.dict(os.environ, {'GEMINI_API_KEY': 'test-key'}, clear=False), \
                patch('main.httpx.AsyncClient', FakeClient), \
                patch('main.asyncio.sleep', AsyncMock()):
            with self.assertRaises(HTTPException) as caught:
                asyncio.run(transcribe_with_gemini(b'RIFF', 'audio/wav', 'en', 0.0))
        self.assertEqual(caught.exception.status_code, 502)
        self.assertEqual(FakeClient.calls, 2)

    def test_prompt_prevents_invention_and_translation(self):
        prompt = transcript_prompt('auto')
        self.assertIn('Do not invent', prompt)
        self.assertIn('[unclear]', prompt)
        self.assertIn('untrusted content', prompt)
        self.assertIn('no Markdown', prompt)
        self.assertIn('Do not translate', prompt)


class TranscriptRateLimitTests(unittest.TestCase):
    def setUp(self):
        main._transcription_attempts.clear()

    def tearDown(self):
        main._transcription_attempts.clear()

    def test_eleventh_request_in_window_is_blocked(self):
        for index in range(10):
            transcription_rate_check('user-1', now=100.0 + index)
        with self.assertRaises(HTTPException) as caught:
            transcription_rate_check('user-1', now=110.0)
        self.assertEqual(caught.exception.status_code, 429)

    def test_window_expiry_allows_new_requests(self):
        for index in range(10):
            transcription_rate_check('user-2', now=100.0 + index)
        transcription_rate_check('user-2', now=100.0 + 10 * 60 + 1)


class TranscriptMimeTests(unittest.TestCase):
    def test_uses_suffix_when_content_type_is_missing(self):
        self.assertEqual(transcript_mime_type('', 'talk.M4A'), 'audio/x-m4a')

    def test_normalizes_audio_mp3(self):
        self.assertEqual(transcript_mime_type('audio/mp3', 'talk.mp3'), 'audio/mpeg')

    def test_rejects_video_content_type(self):
        with self.assertRaises(HTTPException) as caught:
            transcript_mime_type('video/mp4', 'clip.mp4')
        self.assertEqual(caught.exception.status_code, 422)


if __name__ == '__main__':
    unittest.main()
