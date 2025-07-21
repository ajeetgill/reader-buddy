#!/usr/bin/env python3
"""Test script to verify multi-sentence batch streaming"""

import asyncio
import websockets
import json
import time

async def test_streaming():
    uri = "ws://localhost:8001"
    
    # Test text with multiple sentences
    test_text = """
    The quick brown fox jumps over the lazy dog. This is a test of the streaming system.
    We want to see how multiple sentences are batched together. The audio should sound
    more natural and cohesive. Each batch contains several sentences for better prosody.
    Let's add a few more sentences to test. The system should process these in groups.
    This approach reduces the fragmented feeling of sentence-by-sentence generation.
    """
    
    try:
        async with websockets.connect(uri) as websocket:
            print("Connected to WebSocket server")
            
            # Wait for connection confirmation
            response = await websocket.recv()
            print(f"Server response: {response}")
            
            # Send TTS request with streaming enabled
            request = {
                "type": "tts",
                "text": test_text.strip(),
                "voice": "af_bella",
                "speed": 1.0,
                "streaming": True,
                "requestId": f"test_{int(time.time())}"
            }
            
            await websocket.send(json.dumps(request))
            print("Sent TTS request")
            
            # Track batches
            batches_received = []
            chunks_received = 0
            start_time = time.time()
            
            # Receive responses
            while True:
                try:
                    response = await asyncio.wait_for(websocket.recv(), timeout=30.0)
                    data = json.loads(response)
                    
                    if data['type'] == 'stream_start':
                        print(f"\nStream started - Total sentences: {data.get('totalSentences', 'unknown')}")
                        
                    elif data['type'] == 'audio_chunk':
                        chunks_received += 1
                        batch_info = f"Batch {data.get('batchStart', '?')}-{data.get('batchEnd', '?')}"
                        
                        if batch_info not in batches_received:
                            batches_received.append(batch_info)
                            print(f"\nNew batch: {batch_info}")
                        
                        print(f"  Chunk {data['chunkIndex']}: {data['samples']} samples", end='')
                        if data.get('batchComplete'):
                            print(" [Batch Complete]")
                        else:
                            print()
                            
                    elif data['type'] == 'stream_end':
                        duration = time.time() - start_time
                        print(f"\nStream completed:")
                        print(f"  Total chunks: {data['totalChunks']}")
                        print(f"  Total samples: {data['totalSamples']}")
                        print(f"  Audio duration: {data['duration']:.2f}s")
                        print(f"  Streaming time: {duration:.2f}s")
                        print(f"  Batches received: {len(batches_received)}")
                        for batch in batches_received:
                            print(f"    - {batch}")
                        break
                        
                    elif data['type'] == 'error':
                        print(f"Error: {data['error']}")
                        break
                        
                except asyncio.TimeoutError:
                    print("Timeout waiting for response")
                    break
                    
    except Exception as e:
        print(f"Connection error: {e}")

if __name__ == "__main__":
    print("Testing multi-sentence batch streaming...")
    asyncio.run(test_streaming())