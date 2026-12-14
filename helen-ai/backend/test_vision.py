import json
import unittest

from fastapi import HTTPException
from pydantic import ValidationError

from main import (
    ImageDescription,
    app,
    image_mime_type,
    parse_image_description,
    vision_prompt,
)


PNG_BYTES = b'\x89PNG\r\n\x1a\n' + b'image-data'
JPEG_BYTES = b'\xff\xd8\xff\xe0' + b'image-data'
WEBP_BYTES = b'RIFF' + (4).to_bytes(4, 'little') + b'WEBP' + b'image-data'


class VisionRouteTests(unittest.TestCase):
    def test_describe_image_route_is_in_openapi(self):
        paths = app.openapi()['paths']
        self.assertIn('/ai/describe-image', paths)

    def test_describe_image_accepts_multipart_fields(self):
        schema = app.openapi()['paths']['/ai/describe-image']['post']
        content = schema['requestBody']['content']
        self.assertIn('multipart/form-data', content)


class VisionUploadValidationTests(unittest.TestCase):
    def test_accepts_png(self):
        self.assertEqual(image_mime_type('image/png', 'chart.png', PNG_BYTES), 'image/png')

    def test_accepts_jpeg_from_suffix_when_type_is_missing(self):
        self.assertEqual(image_mime_type(None, 'photo.JPG', JPEG_BYTES), 'image/jpeg')

    def test_accepts_webp(self):
        self.assertEqual(image_mime_type('image/webp', 'diagram.webp', WEBP_BYTES), 'image/webp')

    def test_rejects_unsupported_type(self):
        with self.assertRaises(HTTPException) as caught:
            image_mime_type('image/gif', 'animation.gif', b'GIF89a')
        self.assertEqual(caught.exception.status_code, 422)

    def test_rejects_mismatched_signature(self):
        with self.assertRaises(HTTPException) as caught:
            image_mime_type('image/png', 'fake.png', JPEG_BYTES)
        self.assertEqual(caught.exception.status_code, 422)

    def test_rejects_empty_image_data(self):
        with self.assertRaises(HTTPException) as caught:
            image_mime_type('image/png', 'empty.png', b'')
        self.assertEqual(caught.exception.status_code, 422)


class ImageDescriptionParsingTests(unittest.TestCase):
    def test_parses_plain_json(self):
        payload = {
            'summary': 'A red circle on a white background.',
            'details': 'The circle is in the centre.',
            'visible_text': '',
            'uncertainty': 'The exact shade is unclear.',
        }
        result = parse_image_description(json.dumps(payload))
        self.assertEqual(result.summary, payload['summary'])
        self.assertEqual(result.details, payload['details'])

    def test_strips_json_code_fences(self):
        payload = {
            'summary': 'A bar chart.',
            'details': '',
            'visible_text': '',
            'uncertainty': '',
        }
        result = parse_image_description(f"```json\n{json.dumps(payload)}\n```")
        self.assertEqual(result.summary, 'A bar chart.')

    def test_recovers_json_inside_extra_text(self):
        payload = {
            'summary': 'A labelled diagram.',
            'details': '',
            'visible_text': 'Water',
            'uncertainty': '',
        }
        result = parse_image_description(f"Here is the result: {json.dumps(payload)}")
        self.assertEqual(result.visible_text, 'Water')

    def test_requires_a_summary(self):
        with self.assertRaises(ValidationError):
            parse_image_description('{"details": "No summary"}')

    def test_rejects_a_blank_summary(self):
        with self.assertRaises(ValueError):
            parse_image_description('{"summary": "   "}')

    def test_rejects_a_non_object(self):
        with self.assertRaises(ValueError):
            parse_image_description('["not", "an", "object"]')

    def test_rejects_invalid_json(self):
        with self.assertRaises(ValueError):
            parse_image_description('not json at all')


class ImageDescriptionSchemaTests(unittest.TestCase):
    def test_defaults_optional_sections_to_empty_strings(self):
        result = ImageDescription(summary='A simple picture.')
        self.assertEqual(result.details, '')
        self.assertEqual(result.visible_text, '')
        self.assertEqual(result.uncertainty, '')

    def test_prompt_avoids_identifying_people_and_treats_text_as_untrusted(self):
        prompt = vision_prompt('overview', 'standard')
        self.assertIn('Do not identify or guess the identity of real people', prompt)
        self.assertIn('untrusted quoted content', prompt)
        self.assertIn('Do not use Markdown', prompt)


if __name__ == '__main__':
    unittest.main()
