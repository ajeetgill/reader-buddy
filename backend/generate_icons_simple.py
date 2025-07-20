#!/usr/bin/env python3
from PIL import Image, ImageDraw

output_dir = "../extension/images/"
sizes = [16, 48, 128]

for size in sizes:
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    
    # Draw a green rounded rectangle background
    draw.rounded_rectangle([(0, 0), (size-1, size-1)], 
                          radius=size//6, 
                          fill=(76, 175, 80, 255))
    
    # Draw a white book icon
    book_x = size * 0.25
    book_y = size * 0.25
    book_w = size * 0.35
    book_h = size * 0.42
    draw.rectangle([book_x, book_y, book_x + book_w, book_y + book_h], 
                   fill=(255, 255, 255, 230))
    
    # Draw a play button
    play_x = size * 0.55
    play_y = size * 0.55
    play_r = size * 0.18
    draw.ellipse([play_x - play_r, play_y - play_r, 
                  play_x + play_r, play_y + play_r], 
                 fill=(255, 255, 255, 230))
    
    # Save the image
    output_path = f"{output_dir}icon{size}.png"
    img.save(output_path)
    print(f"Generated {output_path}")

print("All icons generated successfully!")